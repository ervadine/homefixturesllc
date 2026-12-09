// config/mailer.config.js
'use strict';

const nodemailer = require('nodemailer');
const logger     = require('./logger.config');

// ═══════════════════════════════════════════════════════════════
// CONFIG
// ═══════════════════════════════════════════════════════════════

const {
  SMTP_HOST = 'smtp.gmail.com',
  SMTP_PORT = '587',
  SMTP_SECURE,
  SMTP_USER,
  SMTP_PASSWORD,
  SMTP_FROM_NAME  = 'HomeFixtures LLC',
  SMTP_FROM_EMAIL,
  SMTP_REPLY_TO,
  APP_NAME        = 'HomeFixtures LLC',
  CLIENT_URL      = 'http://localhost:3000',
  ADMIN_URL       = 'http://localhost:3000/admin',
} = process.env;

const PORT = Number(SMTP_PORT) || 587;
const SECURE =
  SMTP_SECURE !== undefined
    ? String(SMTP_SECURE).toLowerCase() === 'true'
    : PORT === 465;
const FROM_EMAIL = SMTP_FROM_EMAIL || SMTP_USER;

// ═══════════════════════════════════════════════════════════════
// TEMPLATES
// ═══════════════════════════════════════════════════════════════

/* Customer-facing (fr / ht / en) */
const CONTACT_ACK = {
  fr: {
    subject: 'Merci d’avoir contacté HomeFixtures',
    greeting: 'Bonjour',
    title: 'Nous avons bien reçu votre message',
    message:
      'Merci de nous avoir contactés. Notre équipe a bien reçu votre message et vous répondra dans les plus brefs délais.',
    response:
      'Nous examinons votre demande et reviendrons vers vous sous 24 à 48 heures ouvrées.',
    closing: 'Cordialement,',
    signature: 'L’équipe HomeFixtures',
    footer: 'Cet email confirme simplement la réception de votre message.',
  },
  ht: {
    subject: 'Mèsi paske ou kontakte HomeFixtures',
    greeting: 'Bonjou',
    title: 'Nou byen resevwa mesaj ou',
    message:
      'Mèsi paske ou kontakte nou. Ekip nou an resevwa mesaj ou epi l ap reponn ou pi vit posib.',
    response:
      'N ap egzamine demann ou epi n ap retounen jwenn ou nan 24 a 48 è ouvrab.',
    closing: 'Ak tout respè,',
    signature: 'Ekip HomeFixtures',
    footer: 'Imèl sa a konfime sèlman nou resevwa mesaj ou.',
  },
  en: {
    subject: 'Thanks for contacting HomeFixtures',
    greeting: 'Hello',
    title: 'We’ve received your message',
    message:
      'Thank you for reaching out. Our team has received your message and will get back to you shortly.',
    response:
      'We’re reviewing your request and will respond within 24–48 business hours.',
    closing: 'Best regards,',
    signature: 'The HomeFixtures team',
    footer: 'This email simply confirms that your message was received.',
  },
};

/* Admin-facing (English only — internal) */
const RESET_PASSWORD = {
  subject: 'Reset your HomeFixtures admin password',
  title: 'Password reset request',
  intro:
    'We received a request to reset the password on your HomeFixtures admin account.',
  cta: 'Reset your password',
  expiry: 'This link expires in %MINUTES% minutes.',
  ignore:
    'If you didn’t request a password reset, you can safely ignore this email — your password will remain unchanged.',
};

const WELCOME_ADMIN = {
  subject: 'Welcome to the HomeFixtures admin',
  title: 'Your admin account is ready',
  intro:
    'An admin account was created for you on the HomeFixtures platform.',
  cta: 'Sign in to your dashboard',
  ignore:
    'If you weren’t expecting this invitation, please contact your platform administrator.',
};

// ═══════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════

const escapeHtml = (v = '') =>
  String(v).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);

const normalizeLang = (l) =>
  Object.prototype.hasOwnProperty.call(CONTACT_ACK, l) ? l : 'fr';

/** Shared layout wrapper — keeps every template visually consistent. */
const layout = ({ title, preview = '', body, footer = '', ctaHref, ctaLabel }) => {
  const cta = ctaHref
    ? `
      <p style="text-align:center;margin:28px 0;">
        <a href="${escapeHtml(ctaHref)}"
           style="display:inline-block;padding:12px 28px;background:#0f172a;color:#fff;
                  text-decoration:none;border-radius:8px;font-weight:600;font-size:14px;">
          ${escapeHtml(ctaLabel || 'Open')}
        </a>
      </p>`
    : '';

  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin:0;padding:32px 16px;background:#f4f7fb;font-family:Arial,Helvetica,sans-serif;color:#1e293b;">
    <span style="display:none!important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;">
      ${escapeHtml(preview)}
    </span>
    <div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="padding:28px 32px;background:#0f172a;color:#fff;">
        <h1 style="margin:0;font-size:20px;font-weight:700;">${escapeHtml(APP_NAME)}</h1>
      </div>
      <div style="padding:32px;">
        <h2 style="margin:0 0 18px;color:#0f172a;font-size:22px;">${escapeHtml(title)}</h2>
        ${body}
        ${cta}
      </div>
      <div style="padding:18px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;">
        <p style="margin:0;color:#94a3b8;font-size:12px;line-height:1.6;">
          ${escapeHtml(footer)}
        </p>
        <p style="margin:8px 0 0;font-size:12px;">
          <a href="${escapeHtml(CLIENT_URL)}" style="color:#2563eb;text-decoration:none;">
            ${escapeHtml(APP_NAME)}
          </a>
        </p>
      </div>
    </div>
  </body>
</html>`;
};

// ═══════════════════════════════════════════════════════════════
// SERVICE
// ═══════════════════════════════════════════════════════════════

class EmailService {
  constructor() {
    this.transporter = null;
  }

  getTransporter() {
    if (this.transporter) return this.transporter;

    if (!SMTP_USER || !SMTP_PASSWORD || !FROM_EMAIL) {
      throw new Error('Email SMTP credentials are not configured.');
    }

    this.transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: PORT,
      secure: SECURE,
      auth: {
        user: SMTP_USER,
        pass: SMTP_PASSWORD.replace(/\s+/g, ''),
      },
      tls: { rejectUnauthorized: true },
      connectionTimeout: 15000,
      greetingTimeout:   15000,
      socketTimeout:     20000,
    });

    return this.transporter;
  }

  /** Base send — the ONLY place that calls transport.sendMail. */
  async _send({ to, subject, html, text, replyTo }) {
    const transporter = this.getTransporter();
    const result = await transporter.sendMail({
      from: `"${SMTP_FROM_NAME}" <${FROM_EMAIL}>`,
      to,
      replyTo: replyTo || SMTP_REPLY_TO || FROM_EMAIL,
      subject,
      html,
      text,
    });
    logger.info('[email] sent', { to, subject, messageId: result.messageId });
    return { success: true, messageId: result.messageId };
  }

  /* ═══════════════════════════════════════════════════════════
   * CONTACT — acknowledgment to customer
   * ═══════════════════════════════════════════════════════════ */
  async sendContactConfirmation({ to, name, language = 'fr', subject }) {
    if (!to || !String(to).trim()) throw new Error('Recipient email is required.');

    const lang     = normalizeLang(language);
    const content  = CONTACT_ACK[lang];
    const recipient = String(to).trim().toLowerCase();
    const safeName  = escapeHtml(String(name || 'there').trim());
    const origin    = escapeHtml(subject || '');

    const body = `
      <p style="font-size:15px;line-height:1.7;">${escapeHtml(content.greeting)} ${safeName},</p>
      ${origin ? `<p style="font-size:14px;color:#64748b;"><em>Re: ${origin}</em></p>` : ''}
      <p style="font-size:15px;line-height:1.8;color:#475569;">${escapeHtml(content.message)}</p>
      <p style="font-size:15px;line-height:1.8;color:#475569;">${escapeHtml(content.response)}</p>
      <p style="margin-top:28px;font-size:15px;line-height:1.7;">
        ${escapeHtml(content.closing)}<br />
        <strong>${escapeHtml(content.signature)}</strong>
      </p>`;

    const html = layout({
      title: content.title,
      preview: content.message,
      body,
      footer: content.footer,
    });

    const text = [
      `${content.greeting} ${name || 'there'},`,
      '',
      origin ? `Re: ${subject}\n` : '',
      content.title,
      '',
      content.message,
      content.response,
      '',
      content.closing,
      content.signature,
      '',
      content.footer,
    ].filter(Boolean).join('\n');

    return this._send({ to: recipient, subject: content.subject, html, text });
  }

  /* ═══════════════════════════════════════════════════════════
   * MESSAGE REPLY — admin replies to a customer
   * Signature matches MessageService.reply() expectations.
   * NEVER throws — returns { success, messageId?, error? }.
   * ═══════════════════════════════════════════════════════════ */
  async sendMessageReplyEmail({ to, name, subject, content, originalMessage }) {
    try {
      if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(to))) {
        throw new Error('A valid recipient email is required.');
      }
      const replyBody = String(content || '').trim();
      if (!replyBody) throw new Error('Reply content is required.');

      const safeName    = escapeHtml(String(name || 'there').trim());
      const safeSubject = escapeHtml(String(subject || 'Reply from HomeFixtures'));
      const safeReply   = escapeHtml(replyBody).replace(/\n/g, '<br>');
      const quoted      = originalMessage
        ? `<blockquote style="margin:24px 0 0;padding:12px 16px;border-left:3px solid #cbd5e1;
                              color:#64748b;font-size:13px;background:#f8fafc;border-radius:4px;">
             ${escapeHtml(originalMessage).replace(/\n/g, '<br>')}
           </blockquote>`
        : '';

      const body = `
        <p style="font-size:15px;line-height:1.7;">Hello ${safeName},</p>
        <div style="font-size:15px;line-height:1.8;margin:20px 0;color:#334155;">
          ${safeReply}
        </div>
        <p style="margin-top:28px;font-size:15px;line-height:1.7;">
          Best regards,<br />
          <strong>HomeFixtures Support</strong>
        </p>
        ${quoted}`;

      const html = layout({
        title: safeSubject,
        preview: replyBody.slice(0, 120),
        body,
        footer: 'You are receiving this email because you contacted HomeFixtures.',
      });

      const text = [
        `Hello ${name || 'there'},`,
        '',
        replyBody,
        '',
        'Best regards,',
        'HomeFixtures Support',
        originalMessage ? `\n---\n${originalMessage}` : '',
      ].filter(Boolean).join('\n');

      return this._send({
        to: String(to).trim().toLowerCase(),
        subject: String(subject || 'Reply from HomeFixtures'),
        html,
        text,
      });
    } catch (err) {
      logger.error('[email] message reply failed', { to, error: err.message });
      return { success: false, error: err.message };
    }
  }

  /* ═══════════════════════════════════════════════════════════
   * ADMIN — password reset
   * ═══════════════════════════════════════════════════════════ */
  async sendPasswordResetEmail({ to, name, resetToken, expiresInMinutes = 30 }) {
    if (!to || !resetToken) throw new Error('Recipient and token are required.');

    const resetUrl = `${CLIENT_URL.replace(/\/$/, '')}/admin/reset-password?token=${encodeURIComponent(resetToken)}`;
    const safeName = escapeHtml(String(name || 'there').trim());

    const body = `
      <p style="font-size:15px;line-height:1.7;">Hello ${safeName},</p>
      <p style="font-size:15px;line-height:1.8;color:#475569;">${escapeHtml(RESET_PASSWORD.intro)}</p>
      <p style="font-size:14px;color:#64748b;">${escapeHtml(RESET_PASSWORD.expiry.replace('%MINUTES%', expiresInMinutes))}</p>
      <p style="font-size:14px;color:#64748b;">${escapeHtml(RESET_PASSWORD.ignore)}</p>`;

    const html = layout({
      title: RESET_PASSWORD.title,
      preview: RESET_PASSWORD.intro,
      body,
      footer: 'HomeFixtures LLC — security notification',
      ctaHref: resetUrl,
      ctaLabel: RESET_PASSWORD.cta,
    });

    const text = [
      `Hello ${name || 'there'},`,
      '',
      RESET_PASSWORD.intro,
      '',
      `Reset link: ${resetUrl}`,
      RESET_PASSWORD.expiry.replace('%MINUTES%', expiresInMinutes),
      '',
      RESET_PASSWORD.ignore,
    ].join('\n');

    return this._send({
      to: String(to).trim().toLowerCase(),
      subject: RESET_PASSWORD.subject,
      html,
      text,
    });
  }

  /* ═══════════════════════════════════════════════════════════
   * ADMIN — welcome / invite
   * ═══════════════════════════════════════════════════════════ */
  async sendAdminWelcomeEmail({ to, name, loginUrl }) {
    if (!to) throw new Error('Recipient email is required.');
    const safeName = escapeHtml(String(name || 'there').trim());
    const url      = loginUrl || `${CLIENT_URL.replace(/\/$/, '')}/admin/login`;

    const body = `
      <p style="font-size:15px;line-height:1.7;">Hello ${safeName},</p>
      <p style="font-size:15px;line-height:1.8;color:#475569;">${escapeHtml(WELCOME_ADMIN.intro)}</p>
      <p style="font-size:14px;color:#64748b;">${escapeHtml(WELCOME_ADMIN.ignore)}</p>`;

    const html = layout({
      title: WELCOME_ADMIN.title,
      preview: WELCOME_ADMIN.intro,
      body,
      footer: 'HomeFixtures LLC — account notification',
      ctaHref: url,
      ctaLabel: WELCOME_ADMIN.cta,
    });

    const text = [
      `Hello ${name || 'there'},`,
      '',
      WELCOME_ADMIN.intro,
      '',
      `Sign in: ${url}`,
      '',
      WELCOME_ADMIN.ignore,
    ].join('\n');

    return this._send({
      to: String(to).trim().toLowerCase(),
      subject: WELCOME_ADMIN.subject,
      html,
      text,
    });
  }

  /* ═══════════════════════════════════════════════════════════
   * HEALTH
   * ═══════════════════════════════════════════════════════════ */
  async verifyConnection() {
    try {
      await this.getTransporter().verify();
      return { success: true, message: 'SMTP connection verified.' };
    } catch (error) {
      logger.error('[email] SMTP verification failed', { message: error.message });
      return { success: false, message: error.message };
    }
  }

  close() {
    if (this.transporter) {
      this.transporter.close();
      this.transporter = null;
    }
  }
}

// ═══════════════════════════════════════════════════════════════
// EXPORTS
// ═══════════════════════════════════════════════════════════════

const emailService = new EmailService();

module.exports = {
  EmailService,
  emailService,

  // Convenience named helpers used by services
  sendContactConfirmation: (payload) => emailService.sendContactConfirmation(payload),
  sendMessageReplyEmail:   (payload) => emailService.sendMessageReplyEmail(payload),
  sendPasswordResetEmail:  (payload) => emailService.sendPasswordResetEmail(payload),
  sendAdminWelcomeEmail:   (payload) => emailService.sendAdminWelcomeEmail(payload),
};