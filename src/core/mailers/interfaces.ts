import { SenderAccount } from '@/types';

export interface MailOptions {
  from: string;
  fromName: string;
  to: string;
  subject: string;
  body: string;
  html?: string;
  messageId?: string;
  inReplyTo?: string;
  references?: string;
  headers?: Record<string, string>;
}

export interface MailResult {
  success: boolean;
  messageId?: string;
  mode: 'smtp' | 'simulated';
  permanentRecipientFailure?: boolean;
  temporaryRejection?: boolean;
  error?: string;
}

export interface SmtpVerifyResult {
  success: boolean;
  error?: string;
  latencyMs: number;
}

export interface IMailer {
  send(account: SenderAccount, options: MailOptions): Promise<MailResult>;
  verify?(account: SenderAccount): Promise<SmtpVerifyResult>;
}
