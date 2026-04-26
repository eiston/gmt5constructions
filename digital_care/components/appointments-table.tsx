"use client";

import { AppointmentStatus, type AppointmentPeriod } from "@prisma/client";
import { useTransition } from "react";
import { CheckCircle2, Loader2, ShieldAlert, XCircle } from "lucide-react";
import { updateAppointmentStatusAction } from "@/app/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from "@/components/ui/table";

type AppointmentRow = {
  id: string;
  fullName: string;
  projectInquiry: string;
  address: string;
  verifiedAddress: string | null;
  slotDate: string;
  period: AppointmentPeriod;
  status: AppointmentStatus;
  channel: string;
};

const statusVariant: Record<AppointmentStatus, "default" | "secondary" | "outline" | "destructive"> = {
  PENDING: "secondary",
  CONFIRMED: "default",
  COMPLETED: "outline",
  CANCELED: "destructive"
};

const formatSlot = (slotDate: string, period: AppointmentPeriod): string => {
  const date = new Date(slotDate);
  const label = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric"
  }).format(date);

  return `${label} ${period === "MORNING" ? "morning" : "afternoon"}`;
};

export function AppointmentsTable({ appointments }: { appointments: AppointmentRow[] }) {
  const [pending, startTransition] = useTransition();

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Customer</TableHead>
          <TableHead>Project</TableHead>
          <TableHead>Window</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Channel</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {appointments.map((appointment) => (
          <TableRow key={appointment.id}>
            <TableCell>
              <div className="font-medium">{appointment.fullName}</div>
              <div className="text-xs text-muted-foreground">
                {appointment.verifiedAddress ?? appointment.address}
              </div>
            </TableCell>
            <TableCell>{appointment.projectInquiry}</TableCell>
            <TableCell>{formatSlot(appointment.slotDate, appointment.period)}</TableCell>
            <TableCell>
              <Badge variant={statusVariant[appointment.status]}>{appointment.status.toLowerCase()}</Badge>
            </TableCell>
            <TableCell>{appointment.channel}</TableCell>
            <TableCell className="text-right">
              <div className="flex justify-end gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={pending}
                  onClick={() =>
                    startTransition(async () => {
                      await updateAppointmentStatusAction(appointment.id, AppointmentStatus.CONFIRMED);
                    })
                  }
                >
                  {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Confirm
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() =>
                    startTransition(async () => {
                      await updateAppointmentStatusAction(appointment.id, AppointmentStatus.COMPLETED);
                    })
                  }
                >
                  <ShieldAlert className="h-4 w-4" />
                  Complete
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={pending}
                  onClick={() =>
                    startTransition(async () => {
                      await updateAppointmentStatusAction(appointment.id, AppointmentStatus.CANCELED);
                    })
                  }
                >
                  <XCircle className="h-4 w-4" />
                  Cancel
                </Button>
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
