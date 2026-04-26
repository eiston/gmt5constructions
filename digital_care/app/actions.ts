"use server";

import { AppointmentStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/src/lib/prisma";
import { type BookingSettingsInput, updateBookingSettings } from "@/src/services/scheduling";

export const saveBookingSettingsAction = async (input: BookingSettingsInput): Promise<void> => {
  await updateBookingSettings(input);
  revalidatePath("/");
};

export const updateAppointmentStatusAction = async (
  appointmentId: string,
  status: AppointmentStatus
): Promise<void> => {
  await prisma.appointment.update({
    where: { id: appointmentId },
    data: { status }
  });

  revalidatePath("/");
};
