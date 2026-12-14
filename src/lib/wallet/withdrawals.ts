import 'server-only'

import {
  binToHex,
  decodeCashAddress,
  encodeDataPush,
  encodeLockingBytecodeP2pkh,
  encodeTransactionBch,
  generateSigningSerializationBch,
  hash256,
  hexToBin,
  instantiateSecp256k1,
} from '@bitauth/libauth'
import type { Output, TransactionCommon } from '@bitauth/libauth'
import { prisma } from '@/lib/db'
import {
  broadcastTransaction,
  getAddressUtxos,
  getAddressesUtxos,
  type ElectrumUtxo,
} from '@/lib/bch/electrum'
import { normalizeCashAddress, toTokenAwareAddress } from '@/lib/bch/address'
import {
  formatPusdUnits,
  parsePayoutAsset,
  parsePusdInput,
  pusdUnitsToSats,
  satsToPusdUnitsCeil,
  type PayoutAsset,
} from '@/lib/pusd'
import { getPusdDustSats, getPusdTokenId, getPusdRate, type PusdRate } from '@/lib/pusd-server'
import { derivePlatformAddress, derivePlatformPrivateKey } from './platform-wallet'
import { swapPusdToBch } from './swaps'

const DUST_THRESHOLD_SATS = 546n
const MIN_WITHDRAWAL_SATS = 1_000n
const SIGNING_SERIALIZATION_TYPE = 0x41 // SIGHASH_ALL | SIGHASH_FORKID
const TOKEN_PREFIX_OVERHEAD_BYTES = 41
/**
 * Index 0 is reserved for the platform change wallet. User deposit addresses
 * are allocated from a sequence that starts at 1, so no user can receive it.
 */
export const PLATFORM_CHANGE_WALLET_INDEX = 0
/** Upper bound on other platform addresses scanned for a withdrawal. */
const MAX_SOURCE_WALLETS = 100

export class WithdrawalError extends Error {
  readonly status: number

  constructor(message: string, status = 400) {
    super(message)
    this.name = 'WithdrawalError'
    this.status = status
  }
}

export function getWithdrawalFeeSats(): bigint {
  const configured = Number(process.env.WITHDRAWAL_FEE_SATS ?? '1000')
  return BigInt(Number.isFinite(configured) && configured > 0 ? Math.floor(configured) : 1000)
}

export function getWithdrawalFeePusd(rate: PusdRate): bigint {
  return satsToPusdUnitsCeil(getWithdrawalFeeSats(), rate.satsPerPusd)
}

export function getMinimumWithdrawalPusd(): bigint {
  const configured = parsePusdInput(process.env.MIN_WITHDRAWAL_PUSD ?? '1')
  return configured ?? 100n
}

function p2pkhLockingBytecode(address: string): Uint8Array {
  const decoded = decodeCashAddress(address)
  if (typeof decoded === 'string') {
    throw new WithdrawalError(`Invalid address: ${decoded}`)
  }
  if (decoded.type !== 'p2pkh' && decoded.type !== 'p2pkhWithTokens') {
    throw new WithdrawalError('Withdrawals currently support P2PKH addresses only')
  }
  return encodeLockingBytecodeP2pkh(decoded.payload)
}

function normalizeAddress(address: string): string {
  const normalized = normalizeCashAddress(address)
  if (!normalized) {
    throw new WithdrawalError('Invalid BCH address')
  }
  return normalized
}

function tokenAmountBytes(amount: bigint): number {
  if (amount < 0xfdn) return 1
  if (amount <= 0xffffn) return 3
  if (amount <= 0xffffffffn) return 5
  return 9
}

function estimateTokenTransactionFee(inputCount: number, tokenOutputCount: number): bigint {
  const tokenBytes = tokenOutputCount * (34 + TOKEN_PREFIX_OVERHEAD_BYTES)
  const size = 10 + inputCount * 148 + tokenBytes + 34
  return BigInt(Math.ceil(size * 1) + 100)
}

export type PlatformSource = {
  address: string
  derivationIndex: number
  utxos: ElectrumUtxo[]
  /** The withdrawing user's own deposit address. */
  isUser?: boolean
}

type SourcedUtxo = ElectrumUtxo & {
  address: string
  derivationIndex: number
  /** 0 for the withdrawing user's address, 1 for every other platform address. */
  priority: number
}

function sourceUtxos(sources: PlatformSource[]): SourcedUtxo[] {
  return sources.flatMap((source) =>
    source.utxos.map((utxo) => ({
      ...utxo,
      address: source.address,
      derivationIndex: source.derivationIndex,
      priority: source.isUser ? 0 : 1,
    })),
  )
}

function isPusdToken(utxo: ElectrumUtxo, tokenId: string): boolean {
  return Boolean(
    utxo.token && !utxo.token.nft && utxo.token.category.toLowerCase() === tokenId.toLowerCase(),
  )
}

function pusdBalance(utxos: ElectrumUtxo[], tokenId: string): bigint {
  return utxos
    .filter((utxo) => isPusdToken(utxo, tokenId))
    .reduce((sum, utxo) => sum + (utxo.token?.amount ?? 0n), 0n)
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Collects UTXOs from the withdrawing user's address, the platform change
 * wallet, and other platform addresses. The platform custodies every key, so a
 * withdrawal can be sourced from wherever the funds are — game payouts are
 * credited in the ledger only, and a winner's own address may not hold the
 * tokens they won.
 */
async function loadPlatformSources(
  userId: string,
  wallet: { address: string; derivationIndex: number },
  allowUnconfirmedTxids: Set<string> = new Set(),
): Promise<PlatformSource[]> {
  const changeWallet = derivePlatformAddress(PLATFORM_CHANGE_WALLET_INDEX)
  const others = await prisma.platformWallet.findMany({
    where: { userId: { not: userId }, address: { not: changeWallet.address } },
    orderBy: { derivationIndex: 'asc' },
    take: MAX_SOURCE_WALLETS,
    select: { address: true, derivationIndex: true },
  })

  const addresses = [wallet.address, changeWallet.address, ...others.map((other) => other.address)]

  let utxosByAddress: Map<string, ElectrumUtxo[]>
  try {
    utxosByAddress = await getAddressesUtxos(addresses)
  } catch (error) {
    throw new WithdrawalError(
      `Unable to load platform wallet UTXOs: ${error instanceof Error ? error.message : String(error)}`,
      502,
    )
  }

  // Never spend an unconfirmed deposit output that has not been credited yet:
  // that would use an asset while also creating the matching liability. Change
  // outputs on the platform change wallet, and swap outputs created moments
  // ago, are platform-owned and safe to spend.
  const usable = (utxos: ElectrumUtxo[]) =>
    utxos.filter((utxo) => utxo.height > 0 || allowUnconfirmedTxids.has(utxo.tx_hash))

  return [
    {
      address: wallet.address,
      derivationIndex: wallet.derivationIndex,
      utxos: usable(utxosByAddress.get(wallet.address) ?? []),
      isUser: true,
    },
    {
      address: changeWallet.address,
      derivationIndex: PLATFORM_CHANGE_WALLET_INDEX,
      // The change wallet has no deposit rows, so every output there is
      // platform-owned.
      utxos: utxosByAddress.get(changeWallet.address) ?? [],
    },
    ...others.map((other) => ({
      address: other.address,
      derivationIndex: other.derivationIndex,
      utxos: usable(utxosByAddress.get(other.address) ?? []),
    })),
  ]
}

export type BuiltWithdrawal = {
  rawTransactionHex: string
  feeSats: bigint
  inputSats: bigint
  selectedUtxos: ElectrumUtxo[]
}

/**
 * Builds and signs a P2PKH BCH withdrawal. Funds are selected across the
 * supplied platform sources; every input is signed with the key for the address
 * that owns it. The private keys are derived in memory and are not returned.
 */
export async function buildSignedWithdrawal(params: {
  platformAddress: string
  derivationIndex: number
  toAddress: string
  amountSats: bigint
  utxos?: ElectrumUtxo[]
  sources?: PlatformSource[]
  changeAddress?: string
}): Promise<BuiltWithdrawal> {
  const { platformAddress, derivationIndex, toAddress, amountSats } = params
  if (amountSats < MIN_WITHDRAWAL_SATS) {
    throw new WithdrawalError(`Minimum BCH withdrawal is ${MIN_WITHDRAWAL_SATS} sats`)
  }

  const destinationLocking = p2pkhLockingBytecode(toAddress)
  const all: SourcedUtxo[] = params.sources
    ? sourceUtxos(params.sources)
    : (
        params.utxos ??
        (await getAddressUtxos(platformAddress).catch((error: unknown) => {
          throw new WithdrawalError(
            `Unable to load platform wallet UTXOs: ${error instanceof Error ? error.message : String(error)}`,
            502,
          )
        }))
      ).map((utxo) => ({
        ...utxo,
        address: platformAddress,
        derivationIndex,
        priority: 0,
      }))

  const spendable = all.filter((utxo) => !utxo.token)
  if (spendable.length === 0) {
    throw new WithdrawalError('The platform wallet has no spendable BCH outputs yet', 409)
  }

  const sorted = [...spendable].sort((a, b) => b.value - a.value)
  const selected: SourcedUtxo[] = []
  let inputSats = 0n
  let feeSats = getWithdrawalFeeSats()

  for (const utxo of sorted) {
    const value = BigInt(utxo.value)
    selected.push(utxo)
    inputSats += value

    // 1 sat/byte estimate plus the configured floor.
    const estimatedSize = 10 + selected.length * 148 + 2 * 34
    const estimatedFee = BigInt(Math.ceil(estimatedSize * 1) + 100)
    feeSats = estimatedFee > feeSats ? estimatedFee : feeSats

    if (inputSats >= amountSats + feeSats) break
  }

  if (inputSats < amountSats + feeSats) {
    throw new WithdrawalError('The platform wallet does not have enough confirmed funds', 409)
  }

  let changeSats = inputSats - amountSats - feeSats
  if (changeSats > 0n && changeSats < DUST_THRESHOLD_SATS) {
    feeSats += changeSats
    changeSats = 0n
  }

  const changeLocking = p2pkhLockingBytecode(params.changeAddress ?? platformAddress)
  const outputs: Output[] = [{ lockingBytecode: destinationLocking, valueSatoshis: amountSats }]
  if (changeSats >= DUST_THRESHOLD_SATS) {
    outputs.push({ lockingBytecode: changeLocking, valueSatoshis: changeSats })
  }

  const sourceOutputs: Output[] = selected.map((utxo) => ({
    lockingBytecode: p2pkhLockingBytecode(utxo.address),
    valueSatoshis: BigInt(utxo.value),
  }))

  const transaction: TransactionCommon = {
    version: 2,
    inputs: selected.map((utxo) => ({
      outpointIndex: utxo.tx_pos,
      outpointTransactionHash: hexToBin(utxo.tx_hash),
      sequenceNumber: 0xffffffff,
      unlockingBytecode: new Uint8Array(),
    })),
    outputs,
    locktime: 0,
  }

  await signP2pkhInputs({
    transaction,
    sourceOutputs,
    derivationIndexes: selected.map((utxo) => utxo.derivationIndex),
  })

  return {
    rawTransactionHex: binToHex(encodeTransactionBch(transaction)),
    feeSats,
    inputSats,
    selectedUtxos: selected,
  }
}

export type BuiltTokenWithdrawal = BuiltWithdrawal & {
  tokenInputAmount: bigint
  tokenChangeAmount: bigint
}

/**
 * Builds and signs a PUSD CashToken withdrawal. Token outputs need BCH dust, so
 * the builder tops up the fee/dust from non-token UTXOs. Sources may span
 * several platform addresses; token change returns to `changeAddress`.
 */
export async function buildSignedTokenWithdrawal(params: {
  platformAddress: string
  derivationIndex: number
  toAddress: string
  amountPusd: bigint
  tokenId: string
  utxos?: ElectrumUtxo[]
  sources?: PlatformSource[]
  changeAddress?: string
}): Promise<BuiltTokenWithdrawal> {
  const { platformAddress, derivationIndex, toAddress, amountPusd, tokenId } = params
  if (amountPusd <= 0n) throw new WithdrawalError('Withdrawal amount must be positive')

  const destinationLocking = p2pkhLockingBytecode(toAddress)
  const all: SourcedUtxo[] = params.sources
    ? sourceUtxos(params.sources)
    : (
        params.utxos ??
        (await getAddressUtxos(platformAddress).catch((error: unknown) => {
          throw new WithdrawalError(
            `Unable to load platform wallet UTXOs: ${error instanceof Error ? error.message : String(error)}`,
            502,
          )
        }))
      ).map((utxo) => ({
        ...utxo,
        address: platformAddress,
        derivationIndex,
        priority: 0,
      }))

  const tokenUtxos = all
    .filter((utxo) => isPusdToken(utxo, tokenId))
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority
      return Number((b.token?.amount ?? 0n) - (a.token?.amount ?? 0n))
    })

  const selected: SourcedUtxo[] = []
  let tokenInputAmount = 0n
  for (const utxo of tokenUtxos) {
    selected.push(utxo)
    tokenInputAmount += utxo.token?.amount ?? 0n
    if (tokenInputAmount >= amountPusd) break
  }
  if (tokenInputAmount < amountPusd) {
    throw new WithdrawalError('The platform wallet does not have enough PUSD', 409)
  }

  const tokenChangeAmount = tokenInputAmount - amountPusd
  const tokenOutputCount = tokenChangeAmount > 0n ? 2 : 1
  const dust = getPusdDustSats()

  let inputSats = selected.reduce((sum, utxo) => sum + BigInt(utxo.value), 0n)
  let feeSats = estimateTokenTransactionFee(selected.length, tokenOutputCount)
  const bchUtxos = all.filter((utxo) => !utxo.token).sort((a, b) => b.value - a.value)

  // Top up token-output dust and the miner fee from plain BCH outputs.
  for (const utxo of bchUtxos) {
    if (inputSats >= BigInt(tokenOutputCount) * dust + feeSats) break
    selected.push(utxo)
    inputSats += BigInt(utxo.value)
    feeSats = estimateTokenTransactionFee(selected.length, tokenOutputCount)
  }

  const dustTotal = BigInt(tokenOutputCount) * dust
  if (inputSats < dustTotal + feeSats) {
    throw new WithdrawalError('The platform wallet has no BCH for token dust and fees', 409)
  }

  let changeSats = inputSats - dustTotal - feeSats
  if (changeSats > 0n && changeSats < DUST_THRESHOLD_SATS) {
    feeSats += changeSats
    changeSats = 0n
  }

  const changeLocking = p2pkhLockingBytecode(params.changeAddress ?? platformAddress)
  const category = hexToBin(tokenId)
  const outputs: Output[] = [
    {
      lockingBytecode: destinationLocking,
      valueSatoshis: dust,
      token: { category, amount: amountPusd },
    },
  ]
  if (tokenChangeAmount > 0n) {
    outputs.push({
      lockingBytecode: changeLocking,
      valueSatoshis: dust,
      token: { category, amount: tokenChangeAmount },
    })
  }
  if (changeSats >= DUST_THRESHOLD_SATS) {
    outputs.push({ lockingBytecode: changeLocking, valueSatoshis: changeSats })
  }

  const sourceOutputs: Output[] = selected.map((utxo) => ({
    lockingBytecode: p2pkhLockingBytecode(utxo.address),
    valueSatoshis: BigInt(utxo.value),
    token: utxo.token
      ? {
          category: hexToBin(utxo.token.category),
          amount: utxo.token.amount,
        }
      : undefined,
  }))

  const transaction: TransactionCommon = {
    version: 2,
    inputs: selected.map((utxo) => ({
      outpointIndex: utxo.tx_pos,
      outpointTransactionHash: hexToBin(utxo.tx_hash),
      sequenceNumber: 0xffffffff,
      unlockingBytecode: new Uint8Array(),
    })),
    outputs,
    locktime: 0,
  }

  await signP2pkhInputs({
    transaction,
    sourceOutputs,
    derivationIndexes: selected.map((utxo) => utxo.derivationIndex),
  })

  return {
    rawTransactionHex: binToHex(encodeTransactionBch(transaction)),
    feeSats,
    inputSats,
    selectedUtxos: selected,
    tokenInputAmount,
    tokenChangeAmount,
  }
}

async function signP2pkhInputs(params: {
  transaction: TransactionCommon
  sourceOutputs: Output[]
  derivationIndex?: number
  derivationIndexes?: number[]
}): Promise<void> {
  const { transaction, sourceOutputs } = params
  const indexes =
    params.derivationIndexes ??
    transaction.inputs.map(() => {
      if (params.derivationIndex === undefined) {
        throw new WithdrawalError('Missing platform wallet derivation index', 500)
      }
      return params.derivationIndex
    })
  const secp = await instantiateSecp256k1()

  transaction.inputs.forEach((input, inputIndex) => {
    const sourceOutput = sourceOutputs[inputIndex]
    const index = indexes[inputIndex]
    if (!sourceOutput || index === undefined) {
      throw new WithdrawalError('Missing source output', 500)
    }

    // Sign each input with the key for the address that owns it.
    const privateKey = derivePlatformPrivateKey(index)
    try {
      const publicKey = secp.derivePublicKeyCompressed(privateKey)
      if (typeof publicKey === 'string') {
        throw new WithdrawalError('Unable to derive platform wallet public key', 500)
      }

      const preimage = generateSigningSerializationBch(
        { inputIndex, sourceOutputs, transaction },
        {
          coveredBytecode: sourceOutput.lockingBytecode,
          signingSerializationType: Uint8Array.of(SIGNING_SERIALIZATION_TYPE),
        },
      )
      const signature = secp.signMessageHashDER(privateKey, hash256(preimage))
      if (typeof signature === 'string') {
        throw new WithdrawalError(`Unable to sign withdrawal: ${signature}`, 500)
      }

      const signatureWithType = new Uint8Array(signature.length + 1)
      signatureWithType.set(signature, 0)
      signatureWithType[signature.length] = SIGNING_SERIALIZATION_TYPE

      input.unlockingBytecode = new Uint8Array([
        ...encodeDataPush(signatureWithType),
        ...encodeDataPush(publicKey),
      ])
    } finally {
      // Best-effort wipe of the temporary signing key.
      privateKey.fill(0)
    }
  })
}

/**
 * Sells PUSD for BCH to fund a BCH payout. The sale is sent from the addresses
 * that hold the tokens, so the proceeds land back on those addresses and the
 * BCH withdrawal builder can spend them. Partial swaps are recorded as they
 * happen; a failure after a broadcast must never refund the user's PUSD.
 *
 * Only one Cauldron sale is made per withdrawal. The Cauldron indexer keeps
 * reporting a pool's pre-swap UTXO until that swap is mined, so a second
 * back-to-back sale spends an already-spent pool output and is rejected with
 * `txn-mempool-conflict`. When no single address holds the full amount, the
 * PUSD is first gathered onto the platform change wallet in one signed token
 * transaction and then sold once.
 */
async function swapPusdForBchPayout(params: {
  sources: PlatformSource[]
  amountPusd: bigint
  swapTxids: string[]
  onSwap?: () => Promise<void>
}): Promise<void> {
  const tokenId = getPusdTokenId()
  const candidates = params.sources
    .map((source) => ({
      source,
      pusd: pusdBalance(source.utxos, tokenId),
    }))
    .filter((candidate) => candidate.pusd > 0n)
    .sort((a, b) => {
      if (Boolean(a.source.isUser) !== Boolean(b.source.isUser)) {
        return a.source.isUser ? -1 : 1
      }
      return Number(b.pusd - a.pusd)
    })

  const available = candidates.reduce((sum, candidate) => sum + candidate.pusd, 0n)
  if (available < params.amountPusd) {
    throw new WithdrawalError(
      'The platform wallet does not have enough PUSD to fund the BCH payout',
      409,
    )
  }

  const sell = async (source: PlatformSource, utxos: ElectrumUtxo[]) => {
    const result = await swapPusdToBch({
      platformAddress: source.address,
      derivationIndex: source.derivationIndex,
      amountPusd: params.amountPusd,
      utxos,
    })
    params.swapTxids.push(result.txid)
    if (params.onSwap) await params.onSwap()
  }

  // Prefer the user's own address when it covers the sale, then any other
  // single address that can. This avoids a second Cauldron swap entirely.
  const single = candidates.find((candidate) => candidate.pusd >= params.amountPusd)
  if (single) {
    await sell(single.source, single.source.utxos)
    return
  }

  const change = derivePlatformAddress(PLATFORM_CHANGE_WALLET_INDEX)
  const changeSource = params.sources.find((source) => source.address === change.address)
  if (!changeSource) {
    throw new WithdrawalError('The platform change wallet is unavailable', 500)
  }

  // Move enough PUSD onto the change wallet. The token change also lands
  // there, so the whole sale can be sourced from a single address.
  const consolidation = await buildSignedTokenWithdrawal({
    sources: params.sources,
    platformAddress: change.address,
    derivationIndex: PLATFORM_CHANGE_WALLET_INDEX,
    toAddress: change.address,
    amountPusd: params.amountPusd,
    tokenId,
    changeAddress: change.address,
  })
  const consolidationTxid = await broadcastTransaction(consolidation.rawTransactionHex)
  params.swapTxids.push(consolidationTxid)
  if (params.onSwap) await params.onSwap()

  // The consolidated output is unconfirmed; poll briefly for Electrum to
  // expose it before building the sale.
  let changeUtxos = await getAddressUtxos(change.address)
  for (
    let attempt = 0;
    attempt < 10 && pusdBalance(changeUtxos, tokenId) < params.amountPusd;
    attempt += 1
  ) {
    await sleep(400)
    changeUtxos = await getAddressUtxos(change.address)
  }
  if (pusdBalance(changeUtxos, tokenId) < params.amountPusd) {
    throw new WithdrawalError('The PUSD sale is still settling. Retry the withdrawal shortly.', 409)
  }

  await sell(changeSource, changeUtxos)
}

export type WithdrawalResult = {
  id: string
  txid: string
  payoutAsset: PayoutAsset
  amountPusd: bigint
  feePusd: bigint
  amountSats: bigint
  feeSats: bigint
}

export type WithdrawalRequest = {
  userId: string
  amountPusd: bigint
  payoutAsset: PayoutAsset
  requestedAddress?: string
}

/**
 * Reserves the PUSD balance, builds/broadcasts the payout, and records the
 * withdrawal. The reservation uses a conditional decrement so concurrent
 * requests cannot overdraw the account.
 */
export async function withdraw(params: WithdrawalRequest): Promise<WithdrawalResult> {
  const { userId, amountPusd } = params
  const payoutAsset = parsePayoutAsset(params.payoutAsset)
  if (!payoutAsset) throw new WithdrawalError('Choose a valid payout asset')

  const minimum = getMinimumWithdrawalPusd()
  if (amountPusd < minimum) {
    throw new WithdrawalError(`Minimum withdrawal is ${formatPusdUnits(minimum)} PUSD`)
  }

  const [user, wallet, rate] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId } }),
    prisma.platformWallet.findUnique({ where: { userId } }),
    getPusdRate(),
  ])

  if (!user) throw new WithdrawalError('Not signed in', 401)
  if (!wallet) throw new WithdrawalError('Platform wallet not found', 404)
  if (!user.bchAddress) {
    throw new WithdrawalError('Connect a payout wallet before withdrawing', 409)
  }

  const payoutAddress = normalizeAddress(user.bchAddress)
  if (params.requestedAddress) {
    const requested = normalizeAddress(params.requestedAddress)
    if (requested !== payoutAddress) {
      throw new WithdrawalError('Withdrawals can only be sent to your linked wallet', 403)
    }
  }

  const feePusd = getWithdrawalFeePusd(rate)
  const totalPusd = amountPusd + feePusd
  const tokenId = getPusdTokenId()
  const changeAddress = derivePlatformAddress(PLATFORM_CHANGE_WALLET_INDEX).address

  const withdrawal = await prisma.$transaction(async (tx) => {
    const reserved = await tx.user.updateMany({
      where: { id: userId, balancePusd: { gte: totalPusd } },
      data: { balancePusd: { decrement: totalPusd } },
    })
    if (reserved.count !== 1) {
      throw new WithdrawalError('Insufficient balance', 409)
    }

    return tx.withdrawal.create({
      data: {
        userId,
        toAddress: payoutAddress,
        payoutAsset,
        amountPusd,
        feePusd,
        amountSats: 0n,
        feeSats: 0n,
        status: 'PENDING',
      },
    })
  })

  // Set as soon as the transaction is on the network. The reservation must not
  // be refunded after this point, even if recording the withdrawal fails.
  let broadcastTxid: string | null = null
  const swapTxids: string[] = []

  try {
    if (payoutAsset === 'PUSD') {
      const sources = await loadPlatformSources(userId, wallet)
      const built = await buildSignedTokenWithdrawal({
        sources,
        platformAddress: wallet.address,
        derivationIndex: wallet.derivationIndex,
        toAddress: toTokenAwareAddress(payoutAddress),
        amountPusd,
        tokenId,
        changeAddress,
      })
      broadcastTxid = await broadcastTransaction(built.rawTransactionHex)
      return await finalizeWithdrawal({
        withdrawalId: withdrawal.id,
        userId,
        payoutAsset,
        txid: broadcastTxid,
        amountPusd,
        feePusd,
        amountSats: 0n,
        feeSats: built.feeSats,
        totalPusd,
        swapTxid: null,
      })
    }

    const amountSats = pusdUnitsToSats(amountPusd, rate.satsPerPusd)
    if (amountSats < MIN_WITHDRAWAL_SATS) {
      throw new WithdrawalError(`Minimum BCH withdrawal is ${MIN_WITHDRAWAL_SATS} sats`)
    }

    let sources = await loadPlatformSources(userId, wallet)
    let built: BuiltWithdrawal | null = null
    try {
      built = await buildSignedWithdrawal({
        sources,
        platformAddress: wallet.address,
        derivationIndex: wallet.derivationIndex,
        toAddress: payoutAddress,
        amountSats,
        changeAddress,
      })
    } catch (error) {
      if (!(error instanceof WithdrawalError) || error.status !== 409) throw error

      // Deposits are held as PUSD, so a native-BCH payout has to sell PUSD
      // first. Persist partial swaps so a later failure never refunds sold
      // funds to the user.
      await swapPusdForBchPayout({
        sources,
        amountPusd: totalPusd,
        swapTxids,
        onSwap: async () => {
          await prisma.withdrawal.update({
            where: { id: withdrawal.id },
            data: { swapTxid: swapTxids.join(',') },
          })
        },
      })

      let lastError: unknown = error
      for (let attempt = 0; attempt < 6 && !built; attempt += 1) {
        // Swap outputs are in the mempool; give the indexer a moment to see
        // them before rebuilding the payout.
        await sleep(attempt === 0 ? 250 : 1_200)
        sources = await loadPlatformSources(userId, wallet, new Set(swapTxids))
        try {
          built = await buildSignedWithdrawal({
            sources,
            platformAddress: wallet.address,
            derivationIndex: wallet.derivationIndex,
            toAddress: payoutAddress,
            amountSats,
            changeAddress,
          })
        } catch (retryError) {
          lastError = retryError
          if (!(retryError instanceof WithdrawalError) || retryError.status !== 409) {
            throw retryError
          }
        }
      }
      if (!built) throw lastError
    }

    broadcastTxid = await broadcastTransaction(built.rawTransactionHex)
    return await finalizeWithdrawal({
      withdrawalId: withdrawal.id,
      userId,
      payoutAsset,
      txid: broadcastTxid,
      amountPusd,
      feePusd,
      amountSats,
      feeSats: built.feeSats,
      totalPusd,
      swapTxid: swapTxids.length > 0 ? swapTxids.join(',') : null,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)

    if (broadcastTxid) {
      // The payout left the platform. `finalizeWithdrawal` already recorded
      // the broadcast and the error; never refund in this case.
      if (error instanceof WithdrawalError) throw error
      throw new WithdrawalError(
        `Transaction ${broadcastTxid} was broadcast but could not be recorded. Contact support.`,
        500,
      )
    }

    if (swapTxids.length > 0) {
      // The PUSD was already sold. Refunding now would re-credit the user while
      // the platform holds the swapped BCH, so keep the debit and surface the
      // swap txids for support.
      await prisma.withdrawal.update({
        where: { id: withdrawal.id },
        data: {
          status: 'FAILED',
          swapTxid: swapTxids.join(','),
          error: message,
        },
      })
      if (error instanceof WithdrawalError) throw error
      throw new WithdrawalError(
        `PUSD was converted to BCH (${swapTxids.join(', ')}) but the payout could not be broadcast. Contact support.`,
        500,
      )
    }

    // Nothing reached the network: restore the reservation and mark the
    // attempt as failed.
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { balancePusd: { increment: totalPusd } },
      })
      await tx.withdrawal.update({
        where: { id: withdrawal.id },
        data: {
          status: 'FAILED',
          error: message,
        },
      })
    })

    if (error instanceof WithdrawalError) throw error
    throw new WithdrawalError(`Withdrawal failed: ${message}`, 502)
  }
}

async function finalizeWithdrawal(params: {
  withdrawalId: string
  userId: string
  payoutAsset: PayoutAsset
  txid: string
  amountPusd: bigint
  feePusd: bigint
  amountSats: bigint
  feeSats: bigint
  totalPusd: bigint
  swapTxid?: string | null
}): Promise<WithdrawalResult> {
  const {
    withdrawalId,
    userId,
    payoutAsset,
    txid,
    amountPusd,
    feePusd,
    amountSats,
    feeSats,
    totalPusd,
    swapTxid,
  } = params

  // The transaction is now on the network. Never refund the reservation from
  // here on: the funds have left the platform wallet even if recording fails.
  try {
    const updated = await prisma.$transaction(async (tx) => {
      const broadcast = await tx.withdrawal.update({
        where: { id: withdrawalId },
        data: { status: 'BROADCAST', txid, amountSats, feeSats, swapTxid: swapTxid ?? null },
      })

      const account = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { balancePusd: true },
      })

      await tx.ledgerEntry.create({
        data: {
          userId,
          kind: 'WITHDRAWAL',
          amountPusd: -totalPusd,
          balanceAfterPusd: account.balancePusd,
          reference: `withdrawal:${withdrawalId}`,
          metadata: {
            txid,
            payoutAsset,
            amountPusd: amountPusd.toString(),
            feePusd: feePusd.toString(),
            amountSats: amountSats.toString(),
            feeSats: feeSats.toString(),
          },
        },
      })

      return broadcast
    })

    return {
      id: updated.id,
      txid,
      payoutAsset,
      amountPusd: updated.amountPusd,
      feePusd: updated.feePusd,
      amountSats: updated.amountSats,
      feeSats: updated.feeSats,
    }
  } catch (error) {
    await prisma.withdrawal
      .update({
        where: { id: withdrawalId },
        data: {
          status: 'BROADCAST',
          txid,
          amountSats,
          feeSats,
          swapTxid: swapTxid ?? null,
          error: error instanceof Error ? error.message : String(error),
        },
      })
      .catch(() => undefined)

    throw new WithdrawalError(
      `Transaction ${txid} was broadcast but could not be recorded. Contact support.`,
      500,
    )
  }
}

// Backwards-compatible name for callers that only know the old BCH flow.
export { withdraw as withdrawToLinkedWallet }

export { MIN_WITHDRAWAL_SATS, tokenAmountBytes }
