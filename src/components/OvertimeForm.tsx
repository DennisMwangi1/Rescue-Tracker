import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const overtimeSchema = z.object({
  employeeName: z.string().min(1, "Employee name is required").max(100),
  workDate: z.string().refine((date) => {
    const selectedDate = new Date(date);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return selectedDate <= today;
  }, "Cannot select future dates"),
  startTime: z.string().min(1, "Start time is required"),
  endTime: z.string().min(1, "End time is required"),
  inputLink: z.string().url("Must be a valid URL").min(1, "Input link is required"),
  channelEngagementLink: z.string().url("Must be a valid URL").min(1, "Channel engagement link is required"),
  outputLink: z.string().url("Must be a valid URL").min(1, "Output link is required"),
  requestLink: z.string().url("Must be a valid URL").min(1, "Request link is required"),
  notes: z.string().max(500).optional(),
}).refine((data) => {
  if (!data.startTime || !data.endTime) return true;
  return data.endTime > data.startTime;
}, {
  message: "End time must be after start time",
  path: ["endTime"],
});

type OvertimeFormData = z.infer<typeof overtimeSchema>;

interface OvertimeFormProps {
  onSuccess: () => void;
}

export const OvertimeForm = ({ onSuccess }: OvertimeFormProps) => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const { toast } = useToast();
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<OvertimeFormData>({
    resolver: zodResolver(overtimeSchema),
  });

  useEffect(() => {
    const fetchUserProfile = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) throw new Error("Not authenticated");

        const { data: profile, error } = await supabase
          .from("profiles")
          .select("full_name")
          .eq("id", user.id)
          .single();

        if (error) throw error;
        if (profile) {
          setValue("employeeName", profile.full_name);
        }
      } catch (error: any) {
        toast({
          variant: "destructive",
          title: "Error",
          description: "Failed to load profile information",
        });
      } finally {
        setIsLoading(false);
      }
    };

    fetchUserProfile();
  }, [setValue, toast]);

  const startTime = watch("startTime");
  const endTime = watch("endTime");

  const calculateHours = (start: string, end: string): number => {
    if (!start || !end) return 0;
    
    const [startHour, startMin] = start.split(":").map(Number);
    const [endHour, endMin] = end.split(":").map(Number);
    
    let hours = endHour - startHour;
    let minutes = endMin - startMin;
    
    if (minutes < 0) {
      hours -= 1;
      minutes += 60;
    }
    
    return hours + minutes / 60;
  };

  const hoursWorked = calculateHours(startTime, endTime);

  const onSubmit = async (data: OvertimeFormData) => {
    setIsSubmitting(true);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      // Check for overlapping entries
      const { data: existingEntries, error: checkError } = await supabase
        .from("overtime_submissions")
        .select("start_time, end_time")
        .eq("user_id", user.id)
        .eq("work_date", data.workDate);

      if (checkError) throw checkError;

      if (existingEntries && existingEntries.length > 0) {
        const hasOverlap = existingEntries.some((entry) => {
          const existingStart = entry.start_time;
          const existingEnd = entry.end_time;
          const newStart = data.startTime;
          const newEnd = data.endTime;

          return (
            (newStart >= existingStart && newStart < existingEnd) ||
            (newEnd > existingStart && newEnd <= existingEnd) ||
            (newStart <= existingStart && newEnd >= existingEnd)
          );
        });

        if (hasOverlap) {
          toast({
            variant: "destructive",
            title: "Overlapping Entry",
            description: "You already have an overtime entry that overlaps with this time period.",
          });
          setIsSubmitting(false);
          return;
        }
      }

      const { error } = await supabase.from("overtime_submissions").insert({
        user_id: user.id,
        employee_name: data.employeeName,
        work_date: data.workDate,
        start_time: data.startTime,
        end_time: data.endTime,
        hours_worked: hoursWorked,
        input_link: data.inputLink,
        channel_engagement_link: data.channelEngagementLink,
        output_link: data.outputLink,
        request_link: data.requestLink,
        notes: data.notes || null,
      });

      if (error) throw error;

      toast({
        title: "Success!",
        description: "Overtime submission created successfully.",
      });

      onSuccess();
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <Card className="shadow-md">
        <CardContent className="pt-6">
          <p className="text-muted-foreground text-center">Loading...</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="shadow-md">
      <CardHeader>
        <CardTitle>Submit Overtime</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="employeeName">Employee Name *</Label>
              <Input
                id="employeeName"
                {...register("employeeName")}
                placeholder="John Doe"
                disabled
                className="bg-muted cursor-not-allowed"
              />
              {errors.employeeName && (
                <p className="text-sm text-destructive">{errors.employeeName.message}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="workDate">Date *</Label>
              <Input
                id="workDate"
                type="date"
                {...register("workDate")}
                max={new Date().toISOString().split("T")[0]}
              />
              {errors.workDate && (
                <p className="text-sm text-destructive">{errors.workDate.message}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="startTime">Start Time *</Label>
              <Input
                id="startTime"
                type="time"
                {...register("startTime")}
              />
              {errors.startTime && (
                <p className="text-sm text-destructive">{errors.startTime.message}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="endTime">End Time *</Label>
              <Input
                id="endTime"
                type="time"
                {...register("endTime")}
              />
              {errors.endTime && (
                <p className="text-sm text-destructive">{errors.endTime.message}</p>
              )}
            </div>

            <div className="space-y-2 md:col-span-2">
              <Label>Hours Worked</Label>
              <div className="text-2xl font-bold text-primary">
                {hoursWorked.toFixed(2)} hours
              </div>
            </div>
          </div>

          <div className="space-y-4 pt-4 border-t">
            <h3 className="font-semibold text-sm text-muted-foreground">Links & References</h3>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="inputLink">Input Link *</Label>
                <Input
                  id="inputLink"
                  {...register("inputLink")}
                  placeholder="https://..."
                  type="url"
                />
                {errors.inputLink && (
                  <p className="text-sm text-destructive">{errors.inputLink.message}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="channelEngagementLink">Channel Engagement (Teams) *</Label>
                <Input
                  id="channelEngagementLink"
                  {...register("channelEngagementLink")}
                  placeholder="https://teams.microsoft.com/..."
                  type="url"
                />
                {errors.channelEngagementLink && (
                  <p className="text-sm text-destructive">{errors.channelEngagementLink.message}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="outputLink">Output Link *</Label>
                <Input
                  id="outputLink"
                  {...register("outputLink")}
                  placeholder="https://..."
                  type="url"
                />
                {errors.outputLink && (
                  <p className="text-sm text-destructive">{errors.outputLink.message}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="requestLink">Request Link *</Label>
                <Input
                  id="requestLink"
                  {...register("requestLink")}
                  placeholder="https://..."
                  type="url"
                />
                {errors.requestLink && (
                  <p className="text-sm text-destructive">{errors.requestLink.message}</p>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="notes">Notes</Label>
              <Textarea
                id="notes"
                {...register("notes")}
                placeholder="Additional notes or comments..."
                rows={3}
              />
              {errors.notes && (
                <p className="text-sm text-destructive">{errors.notes.message}</p>
              )}
            </div>
          </div>

          <Button type="submit" className="w-full" disabled={isSubmitting || hoursWorked <= 0}>
            {isSubmitting ? "Submitting..." : "Submit Overtime"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
};
