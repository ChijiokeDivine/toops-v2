-- Private Dual Crash lobbies. The host locks a stake, shares an invite code,
-- and the first player to join fills the match. Public matchmaking is unchanged.

CREATE TYPE "DualPrivateStatus" AS ENUM ('OPEN', 'STARTED', 'CANCELLED', 'EXPIRED');

CREATE TABLE "DualPrivateLobby" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "hostUserId" TEXT NOT NULL,
  "stakePusd" BIGINT NOT NULL,
  "status" "DualPrivateStatus" NOT NULL DEFAULT 'OPEN',
  "matchId" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "DualPrivateLobby_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DualPrivateLobby_code_key" ON "DualPrivateLobby"("code");
CREATE UNIQUE INDEX "DualPrivateLobby_matchId_key" ON "DualPrivateLobby"("matchId");
CREATE INDEX "DualPrivateLobby_status_expiresAt_idx" ON "DualPrivateLobby"("status", "expiresAt");
CREATE INDEX "DualPrivateLobby_hostUserId_idx" ON "DualPrivateLobby"("hostUserId");

ALTER TABLE "DualPrivateLobby"
ADD CONSTRAINT "DualPrivateLobby_hostUserId_fkey"
FOREIGN KEY ("hostUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
