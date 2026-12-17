export interface DryResult {
  verdict: "passed" | "failed";
  reasons: string[];
  output: string;
  pence: number;
}

export function dryRunner(o: { stepMs?: number; steps?: string[]; fail?: boolean }): {
  start(
    manifest: { jobId: string },
    prompt: string,
    onStep: (line: string) => void,
  ): Promise<DryResult>;
  stop(jobId: string): Promise<void>;
  redirect(jobId: string, text: string): Promise<void>;
} {
  const stepMs = o.stepMs ?? 200;
  const steps = o.steps ?? ["read the brief", "worked", "checked"];
  const running = new Map<string, { stop: () => void; onStep: (line: string) => void; notes: string[] }>();

  return {
    start(manifest, prompt, onStep) {
      const output = `dry run: ${prompt.length} characters of prompt`;

      return new Promise<DryResult>((resolve) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;

        const active = {
          onStep,
          notes: [] as string[],
          stop: () => {},
        };

        const finish = (result: DryResult) => {
          if (settled) return;
          settled = true;
          if (timer !== undefined) clearTimeout(timer);
          if (running.get(manifest.jobId) === active) running.delete(manifest.jobId);
          resolve(result);
        };

        active.stop = () => {
          finish({
            verdict: "failed",
            reasons: ["stopped"],
            output,
            pence: 0,
          });
        };

        running.set(manifest.jobId, active);

        let index = 0;

        const next = () => {
          if (settled) return;

          if (index >= steps.length) {
            finish({
              verdict: o.fail ? "failed" : "passed",
              reasons: o.fail ? ["dry run asked to fail"] : [],
              output,
              pence: 0,
            });
            return;
          }

          const step = steps[index++];
          onStep(step);
          if (settled) return;

          timer = setTimeout(next, stepMs);
        };

        next();
      });
    },

    async stop(jobId) {
      const active = running.get(jobId);
      if (active) active.stop();
    },

    async redirect(jobId, text) {
      const active = running.get(jobId);
      if (!active) return;
      active.notes.push(text);
      active.onStep("took a new instruction");
    },
  };
}
