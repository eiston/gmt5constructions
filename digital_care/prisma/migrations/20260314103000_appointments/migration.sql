-- CreateEnum
CREATE TYPE "public"."AppointmentPeriod" AS ENUM ('MORNING', 'AFTERNOON');

-- CreateEnum
CREATE TYPE "public"."AppointmentStatus" AS ENUM ('PENDING', 'CONFIRMED', 'CANCELED', 'COMPLETED');

-- CreateTable
CREATE TABLE "public"."BookingSettings" (
    "id" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'America/Los_Angeles',
    "minimumLeadDays" INTEGER NOT NULL DEFAULT 3,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."BookingWindow" (
    "id" TEXT NOT NULL,
    "settingsId" TEXT NOT NULL,
    "dayOfWeek" INTEGER NOT NULL,
    "period" "public"."AppointmentPeriod" NOT NULL,
    "label" TEXT,
    "startHour" INTEGER NOT NULL,
    "endHour" INTEGER NOT NULL,
    "capacity" INTEGER NOT NULL DEFAULT 6,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingWindow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Appointment" (
    "id" TEXT NOT NULL,
    "contactId" TEXT,
    "fullName" TEXT NOT NULL,
    "projectInquiry" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "verifiedAddress" TEXT,
    "city" TEXT,
    "slotDate" TIMESTAMP(3) NOT NULL,
    "period" "public"."AppointmentPeriod" NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "windowEnd" TIMESTAMP(3) NOT NULL,
    "status" "public"."AppointmentStatus" NOT NULL DEFAULT 'PENDING',
    "notes" TEXT,
    "quoteRequestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Appointment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BookingWindow_settingsId_dayOfWeek_period_key" ON "public"."BookingWindow"("settingsId", "dayOfWeek", "period");

-- CreateIndex
CREATE INDEX "BookingWindow_settingsId_dayOfWeek_enabled_idx" ON "public"."BookingWindow"("settingsId", "dayOfWeek", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "Appointment_quoteRequestId_key" ON "public"."Appointment"("quoteRequestId");

-- CreateIndex
CREATE INDEX "Appointment_slotDate_period_status_idx" ON "public"."Appointment"("slotDate", "period", "status");

-- AddForeignKey
ALTER TABLE "public"."BookingWindow" ADD CONSTRAINT "BookingWindow_settingsId_fkey" FOREIGN KEY ("settingsId") REFERENCES "public"."BookingSettings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Appointment" ADD CONSTRAINT "Appointment_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "public"."Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
