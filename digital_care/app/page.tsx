import { CalendarClock, Clock3, ListTodo } from "lucide-react";
import { AppointmentsTable } from "@/components/appointments-table";
import { BookingSettingsForm } from "@/components/booking-settings-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { prisma } from "@/src/lib/prisma";
import { formatWindowLabel, getBookingSettings, getNextAvailableSlots } from "@/src/services/scheduling";

export const dynamic = "force-dynamic";

const statCards = [
  {
    title: "Upcoming appointments",
    icon: CalendarClock
  },
  {
    title: "Pending confirmation",
    icon: ListTodo
  },
  {
    title: "Lead time",
    icon: Clock3
  }
] as const;

export default async function HomePage() {
  const [settings, appointments, pendingCount, upcomingCount, nextSlots] = await Promise.all([
    getBookingSettings(),
    prisma.appointment.findMany({
      orderBy: [{ slotDate: "asc" }, { period: "asc" }],
      take: 20,
      select: {
        id: true,
        fullName: true,
        projectInquiry: true,
        address: true,
        verifiedAddress: true,
        slotDate: true,
        period: true,
        status: true,
        channel: true
      }
    }),
    prisma.appointment.count({ where: { status: "PENDING" } }),
    prisma.appointment.count({
      where: {
        slotDate: { gte: new Date() },
        status: { in: ["PENDING", "CONFIRMED"] }
      }
    }),
    getNextAvailableSlots(5)
  ]);

  const stats = [String(upcomingCount), String(pendingCount), `${settings.minimumLeadDays} days`];

  return (
    <main className="mx-auto flex min-h-screen max-w-7xl flex-col gap-8 px-4 py-8 sm:px-6 lg:px-8">
      <section className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
        <Card className="border-primary/20 bg-white/85">
          <CardHeader>
            <Badge variant="secondary" className="w-fit">
              Next.js + shadcn UI
            </Badge>
            <CardTitle className="max-w-2xl text-4xl">
              Appointment booking is now database-backed and governed by configurable window rules.
            </CardTitle>
            <CardDescription className="max-w-2xl text-base">
              Every new booking respects the minimum lead time, window capacity, and enabled operating schedule.
            </CardDescription>
          </CardHeader>
        </Card>

        <Card className="border-accent/20 bg-white/80">
          <CardHeader>
            <CardTitle>Next available windows</CardTitle>
            <CardDescription>Preview of the slots the bot and dashboard will offer first.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {nextSlots.map((slot) => (
              <div key={slot} className="rounded-xl border bg-background/90 px-4 py-3 text-sm">
                {formatWindowLabel(slot, false)}
              </div>
            ))}
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {statCards.map((card, index) => {
          const Icon = card.icon;
          return (
            <Card key={card.title} className="border-primary/10 bg-white/85">
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div>
                  <CardDescription>{card.title}</CardDescription>
                  <CardTitle className="mt-2 text-3xl">{stats[index]}</CardTitle>
                </div>
                <Icon className="h-5 w-5 text-primary" />
              </CardHeader>
            </Card>
          );
        })}
      </section>

      <section className="grid gap-8 xl:grid-cols-[1.3fr_0.7fr]">
        <Card className="border-primary/15 bg-white/90">
          <CardHeader>
            <CardTitle>Appointments</CardTitle>
            <CardDescription>Manage current bookings and update their status.</CardDescription>
          </CardHeader>
          <CardContent>
            <AppointmentsTable
              appointments={appointments.map((appointment) => ({
                ...appointment,
                slotDate: appointment.slotDate.toISOString()
              }))}
            />
          </CardContent>
        </Card>

        <BookingSettingsForm settings={settings} />
      </section>
    </main>
  );
}
