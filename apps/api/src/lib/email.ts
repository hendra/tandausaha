import nodemailer from "nodemailer";
import { config } from "../config.js";

type Mail = { to: string; subject: string; text: string; html?: string };

type MailTransporter = ReturnType<typeof nodemailer.createTransport>;
let transporter: MailTransporter | null = null;

function getTransporter() {
  if (transporter) return transporter;
  if (!config.smtpHost) return null;
  transporter = nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpSecure,
    auth: config.smtpUser ? { user: config.smtpUser, pass: config.smtpPass ?? "" } : undefined,
  });
  return transporter;
}

export async function sendEmail(mail: Mail): Promise<void> {
  const tx = getTransporter();
  if (!tx) {
    console.log(
      "[email:console-fallback]",
      JSON.stringify({ to: mail.to, subject: mail.subject, text: mail.text }),
    );
    return;
  }
  await tx.sendMail({
    from: config.emailFrom,
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
  });
}

export function appUrl(path: string): string {
  return `${config.appBaseUrl.replace(/\/$/, "")}${path}`;
}
export function dashboardUrl(path: string): string {
  return `${config.dashboardBaseUrl.replace(/\/$/, "")}${path}`;
}
