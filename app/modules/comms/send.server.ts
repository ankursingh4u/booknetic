export function renderTemplate(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (match, key) => vars[key] ?? match);
}

export type EmailSender = (to: string, subject: string, body: string) => Promise<void>;

/** Resend when RESEND_API_KEY is configured; otherwise logs so local/dev runs don't crash. */
export function resendEmailSender(apiKey: string | undefined): EmailSender {
  if (!apiKey) {
    return async (to, subject) => { console.log("Booknetic notification (no RESEND_API_KEY set):", to, subject); };
  }
  return async (to, subject, body) => {
    const { Resend } = await import("resend");
    const resend = new Resend(apiKey);
    const result = await resend.emails.send({ from: "Booknetic <notifications@booknetic.site>", to, subject, text: body });
    if (result.error) throw new Error(result.error.message);
  };
}
