-- Keno: multiplayer shared-table 20-of-80 number draw.

CREATE TYPE "KenoRoomStatus" AS ENUM ('WAITING', 'SETTLED', 'CANCELLED');

CREATE TABLE "KenoRoom" (
    "id" TEXT NOT NULL,
    "status" "KenoRoomStatus" NOT NULL DEFAULT 'WAITING',
    "stakePusd" BIGINT NOT NULL,
    "spotCount" INTEGER NOT NULL,
    "maxPlayers" INTEGER NOT NULL,
    "feeBps" INTEGER NOT NULL DEFAULT 100,
    "potPusd" BIGINT NOT NULL DEFAULT 0,
    "feePusd" BIGINT NOT NULL DEFAULT 0,
    "prizePoolPusd" BIGINT NOT NULL DEFAULT 0,
    "draw" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
    "serverSeed" TEXT NOT NULL,
    "serverSeedHash" TEXT NOT NULL,
    "locksAt" TIMESTAMP(3) NOT NULL,
    "lockedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KenoRoom_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "KenoPlayer" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "picks" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
    "autoPicked" BOOLEAN NOT NULL DEFAULT false,
    "score" INTEGER NOT NULL DEFAULT 0,
    "rank" INTEGER,
    "payoutPusd" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KenoPlayer_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "KenoRoom_status_locksAt_idx" ON "KenoRoom"("status", "locksAt");
CREATE INDEX "KenoRoom_status_endedAt_idx" ON "KenoRoom"("status", "endedAt");
CREATE INDEX "KenoRoom_createdAt_idx" ON "KenoRoom"("createdAt");
CREATE UNIQUE INDEX "KenoPlayer_roomId_userId_key" ON "KenoPlayer"("roomId", "userId");
CREATE INDEX "KenoPlayer_userId_createdAt_idx" ON "KenoPlayer"("userId", "createdAt");
CREATE INDEX "KenoPlayer_roomId_score_idx" ON "KenoPlayer"("roomId", "score");

ALTER TABLE "KenoPlayer"
ADD CONSTRAINT "KenoPlayer_roomId_fkey"
FOREIGN KEY ("roomId") REFERENCES "KenoRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "KenoPlayer"
ADD CONSTRAINT "KenoPlayer_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
