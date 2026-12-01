"use client";
import { useState } from "react";
import { APIError } from "@/lib/api";
import { useTask } from "@/components/ui";
// Shared creation panels must not blindly repeat a mutation after losing its response.
export function useCreationTask() {
  const task = useTask();
  const [uncertain, setUncertain] = useState(false);
  return {
    ...task,
    busy: task.busy || uncertain,
    error: uncertain
      ? `${task.error}. Creation may have completed. Refresh Files or Project contents to inspect existing resources before starting again.`
      : task.error,
    run: (work: () => Promise<void>) =>
      task.run(async () => {
        if (uncertain) return;
        try {
          await work();
        } catch (error) {
          if (!(error instanceof APIError) || error.status >= 500)
            setUncertain(true);
          throw error;
        }
      }),
  };
}
