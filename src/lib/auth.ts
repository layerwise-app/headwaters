import { env } from 'cloudflare:workers';
import { APIError, betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { admin } from 'better-auth/plugins';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { tanstackStartCookies } from 'better-auth/tanstack-start';
import { db } from '~/db';
import * as schema from '~/db/schema';
import { sendAuthEmail } from '~/lib/auth-email';
import { verifyImportedPassword } from '~/lib/imported-password';
import { config } from '~/config';
import { takeEmail } from '~/server/email';

export const auth = betterAuth({
  baseURL: env.BETTER_AUTH_URL || undefined,
  secret: env.BETTER_AUTH_SECRET || undefined,
  advanced: {
    defaultCookieAttributes: {
      sameSite: 'none',
      secure: true,
      partitioned: true
    }
  },
  database: drizzleAdapter(db, { provider: 'sqlite', schema }),
  emailAndPassword: {
    enabled: true,
    password: { verify: verifyImportedPassword }
  },
  plugins: [
    emailOTP({
      otpLength: 6,
      expiresIn: 300,
      allowedAttempts: 3,
      async sendVerificationOTP({ email, otp, type }) {
        // Address and password codes count toward the same daily limit.
        if (!(await takeEmail(db, new Date(), type, email))) {
          throw new APIError('TOO_MANY_REQUESTS', {
            message: `Headwaters sends ${config.limits.emailsPerDay} emails a day, and today's are used up. Try again tomorrow.`
          });
        }
        await sendAuthEmail({
          email,
          otp,
          type: type === 'change-email' ? 'email-verification' : type
        });
      }
    }),
    admin(),
    // Must be the last plugin so it can attach Set-Cookie to responses.
    tanstackStartCookies()
  ]
});
