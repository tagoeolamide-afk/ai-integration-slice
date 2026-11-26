/**
 * The one corrected try (DeepSeek roles). When an answer fails our schema check, the same conversation
 * continues with the model's own answer and the exact problems, and the model is asked to fix them.
 * How many corrected tries are allowed is retries.invalidOutputRepairs in tally.config.ts (reason there).
 */
export function repairMessages(answer: string, issues: string) {
  return [
    // why: the model sees exactly what it returned, so it fixes that answer instead of starting over
    { role: "assistant" as const, content: answer || "(empty)" },
    {
      role: "user" as const,
      // why: names each failing field and rule, and restates the hard rules, so the fix is targeted, not a fresh guess
      content: `That json object failed validation:\n${issues}\nReturn the corrected json object only. Keep every value taken from the receipt; fix only what is listed. Still never invent values: use null where a value is not printed.`,
    },
  ];
}
