"use client";

import { useState, useTransition } from "react";
import { Loader2, Save } from "lucide-react";
import { saveBookingSettingsAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { BookingSettingsSnapshot } from "@/src/services/scheduling";

const weekdayOptions = [
  { value: "0", label: "Sunday" },
  { value: "1", label: "Monday" },
  { value: "2", label: "Tuesday" },
  { value: "3", label: "Wednesday" },
  { value: "4", label: "Thursday" },
  { value: "5", label: "Friday" },
  { value: "6", label: "Saturday" }
] as const;

type Props = {
  settings: BookingSettingsSnapshot;
};

export function BookingSettingsForm({ settings }: Props) {
  const [pending, startTransition] = useTransition();
  const [timezone, setTimezone] = useState(settings.timezone);
  const [minimumLeadDays, setMinimumLeadDays] = useState(settings.minimumLeadDays);
  const [windows, setWindows] = useState(settings.windows);

  return (
    <Card className="border-primary/15 bg-white/90">
      <CardHeader>
        <CardTitle>Booking configuration</CardTitle>
        <CardDescription>
          New appointments are blocked until they respect the minimum lead time and an enabled booking window.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="timezone">Timezone</Label>
            <Input id="timezone" value={timezone} onChange={(event) => setTimezone(event.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="lead-days">Minimum lead days</Label>
            <Input
              id="lead-days"
              min={3}
              type="number"
              value={minimumLeadDays}
              onChange={(event) => setMinimumLeadDays(Number(event.target.value))}
            />
          </div>
        </div>

        <div className="space-y-3">
          {windows.map((window, index) => (
            <div key={window.id} className="grid gap-4 rounded-2xl border bg-background/80 p-4 md:grid-cols-6">
              <div className="space-y-2">
                <Label>Day</Label>
                <Select
                  value={String(window.dayOfWeek)}
                  onValueChange={(value) =>
                    setWindows((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index ? { ...item, dayOfWeek: Number(value) } : item
                      )
                    )
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {weekdayOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Period</Label>
                <Select
                  value={window.period}
                  onValueChange={(value: "morning" | "afternoon") =>
                    setWindows((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index ? { ...item, period: value } : item
                      )
                    )
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="morning">Morning</SelectItem>
                    <SelectItem value="afternoon">Afternoon</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Start</Label>
                <Input
                  min={0}
                  max={23}
                  type="number"
                  value={window.startHour}
                  onChange={(event) =>
                    setWindows((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index ? { ...item, startHour: Number(event.target.value) } : item
                      )
                    )
                  }
                />
              </div>

              <div className="space-y-2">
                <Label>End</Label>
                <Input
                  min={1}
                  max={23}
                  type="number"
                  value={window.endHour}
                  onChange={(event) =>
                    setWindows((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index ? { ...item, endHour: Number(event.target.value) } : item
                      )
                    )
                  }
                />
              </div>

              <div className="space-y-2">
                <Label>Capacity</Label>
                <Input
                  min={1}
                  type="number"
                  value={window.capacity}
                  onChange={(event) =>
                    setWindows((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index ? { ...item, capacity: Number(event.target.value) } : item
                      )
                    )
                  }
                />
              </div>

              <div className="flex items-end justify-between gap-4">
                <div className="space-y-2">
                  <Label>Enabled</Label>
                  <div>
                    <Switch
                      checked={window.enabled}
                      onCheckedChange={(checked) =>
                        setWindows((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index ? { ...item, enabled: checked } : item
                          )
                        )
                      }
                    />
                  </div>
                </div>
                <span className="text-xs text-muted-foreground">{window.label ?? "Window"}</span>
              </div>
            </div>
          ))}
        </div>

        <Button
          className="w-full sm:w-auto"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              await saveBookingSettingsAction({
                timezone,
                minimumLeadDays: Math.max(3, minimumLeadDays),
                windows
              });
            })
          }
        >
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save booking settings
        </Button>
      </CardContent>
    </Card>
  );
}
