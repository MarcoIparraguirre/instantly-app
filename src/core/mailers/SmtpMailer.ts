import { publicMailAddress } from '../security/ssrfValidator';
import { mailboxToken, OAUTH_MAILBOX } from './mailboxOAuth';
import nodemailer from 'nodemailer';
import { SenderAccount } from '@/types';
import { IMailer, MailOptions, MailResult, SmtpVerifyResult } from './interfaces';

export class SmtpMailer implements IMailer {
  private transporters = new Map<string, ReturnType<typeof nodemailer.createTransport>>();

  private async getTransporter(account: SenderAccount): Promise<ReturnType<typeof nodemailer.createTransport>> {
    const key = `${account.smtpHost}:${account.smtpPort}:${account.smtpUser}:${account.smtpPass}`;
    if (account.smtpPass === OAUTH_MAILBOX) return this.oauthTransport(account);
    let transporter = this.transporters.get(key);
    if (!transporter) {
      transporter = nodemailer.createTransport({
        pool: true,
        maxConnections: 2,
        maxMessages: 100,
        host: await publicMailAddress(account.smtpHost),
        tls: { servername: account.smtpHost, rejectUnauthorized: true },
        requireTLS: account.smtpPort !== 465,
        port: account.smtpPort,
        secure: account.smtpPort === 465,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
        auth: {
          user: account.smtpUser,
          pass: account.smtpPass
        }
      });
      if (this.transporters.size >= 32) {
        const oldest = this.transporters.keys().next().value;
        if (oldest) { this.transporters.get(oldest)?.close(); this.transporters.delete(oldest); }
      }
      this.transporters.set(key, transporter);
    }
    return transporter;
  }

  private async oauthTransport(account: SenderAccount) {
    const accessToken = await mailboxToken(account, account.smtpHost, 'smtp');
    return nodemailer.createTransport({
      host: await publicMailAddress(account.smtpHost), port: 587, requireTLS: true,
      tls: { servername: account.smtpHost, rejectUnauthorized: true },
      connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 15000,
      auth: { type: 'OAuth2', user: account.smtpUser, accessToken },
    });
  }

  async send(account: SenderAccount, options: MailOptions): Promise<MailResult> {
    const key = `${account.smtpHost}:${account.smtpPort}:${account.smtpUser}:${account.smtpPass}`;
    try {
      const transporter = await this.getTransporter(account);

      const info = await transporter.sendMail({
        from: `"${options.fromName}" <${options.from}>`,
        to: options.to,
        subject: options.subject,
        text: options.body,
        ...(options.html ? { html: options.html } : {}),
        ...(options.messageId ? { messageId: options.messageId } : {}),
        ...(options.inReplyTo ? { inReplyTo: options.inReplyTo } : {}),
        ...(options.references ? { references: options.references } : {}),
        ...(options.headers ? { headers: options.headers } : {})
      });

      return {
        success: true,
        messageId: info.messageId,
        mode: 'smtp'
      };
    } catch (err: unknown) {
      // Evict pooled transporter on error so next attempt reconnects cleanly
      const cached = this.transporters.get(key);
      if (cached && typeof cached.close === 'function') {
        try {
          cached.close();
        } catch {}
      }
      this.transporters.delete(key);

      return {
        success: false,
        mode: 'smtp',
        temporaryRejection: err instanceof Error && 'responseCode' in err &&
          Number(err.responseCode) >= 400 && Number(err.responseCode) < 500,
        permanentRecipientFailure: err instanceof Error && 'command' in err &&
          err.command === 'RCPT TO' && 'responseCode' in err && [550, 551, 553].includes(Number(err.responseCode)),
        error: err instanceof Error ? err.message : 'SMTP sending error'
      };
    }
  }

  async verify(account: SenderAccount): Promise<SmtpVerifyResult> {
    const startedAt = Date.now();
    const transporter = account.smtpPass === OAUTH_MAILBOX ? await this.oauthTransport(account) : nodemailer.createTransport({
      pool: false,
      host: await publicMailAddress(account.smtpHost),
        tls: { servername: account.smtpHost, rejectUnauthorized: true },
        requireTLS: account.smtpPort !== 465,
      port: account.smtpPort,
      secure: account.smtpPort === 465,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 8000,
      auth: {
        user: account.smtpUser,
        pass: account.smtpPass
      }
    });

    try {
      await transporter.verify();
      return {
        success: true,
        latencyMs: Date.now() - startedAt
      };
    } catch (err: unknown) {
      return {
        success: false,
        latencyMs: Date.now() - startedAt,
        error: err instanceof Error ? err.message : 'SMTP verification failed'
      };
    } finally {
      if (typeof transporter.close === 'function') {
        try {
          transporter.close();
        } catch {}
      }
    }
  }
}
