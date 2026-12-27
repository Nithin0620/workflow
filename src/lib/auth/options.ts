import { NextAuthOptions } from "next-auth";
import { PrismaAdapter } from "@auth/prisma-adapter";
import GoogleProvider from "next-auth/providers/google";
import GithubProvider from "next-auth/providers/github";
import CredentialsProvider from "next-auth/providers/credentials";
import { prisma } from "@/lib/db/prisma";
import { verifyPassword } from "@/lib/auth/password";
import { z } from "zod";

const credentialsSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

const isProd = process.env.NODE_ENV === "production";
const useSecureCookies = isProd;
const cookiePrefix = useSecureCookies ? "__Secure-" : "";

function getCookieDomain(): string | undefined {
  if (!isProd) {
    return undefined;
  }

  const rawUrl = process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_APP_URL || process.env.VERCEL_URL || "";
  const cleaned = rawUrl.replace(/["']/g, "").trim();

  if (!cleaned) {
    return ".ssh.net.in";
  }

  try {
    const withProto = cleaned.startsWith("http://") || cleaned.startsWith("https://")
      ? cleaned
      : `https://${cleaned}`;
    const hostname = new URL(withProto).hostname;

    if (hostname === "localhost" || hostname === "127.0.0.1") {
      return undefined;
    }
    if (hostname.endsWith("ssh.net.in")) {
      return ".ssh.net.in";
    }
  } catch {
    // If URL parsing fails, fall back to .ssh.net.in in production
  }

  return ".ssh.net.in";
}

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET,
  adapter: PrismaAdapter(prisma) as NextAuthOptions["adapter"],
  session: {
    strategy: "jwt",
  },
  cookies: {
    sessionToken: {
      name: `${cookiePrefix}next-auth.session-token`,
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: useSecureCookies,
        domain: getCookieDomain(),
      },
    },
  },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  providers: [
    // 1. Google OAuth Provider
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID || "dummy-google-client-id",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || "dummy-google-client-secret",
      allowDangerousEmailAccountLinking: true,
    }),

    // 2. GitHub OAuth Provider
    GithubProvider({
      clientId: process.env.GITHUB_CLIENT_ID || "dummy-github-client-id",
      clientSecret: process.env.GITHUB_CLIENT_SECRET || "dummy-github-client-secret",
      allowDangerousEmailAccountLinking: true,
    }),

    // 3. Custom / Legacy Email + Password Credentials Provider
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email", placeholder: "you@company.com" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const parsed = credentialsSchema.safeParse(credentials);
        if (!parsed.success) {
          throw new Error("Invalid credentials format");
        }

        const { email, password } = parsed.data;

        // Find user by email
        const user = await prisma.user.findUnique({
          where: { email: email.toLowerCase() },
        });

        if (!user || !user.passwordHash) {
          throw new Error("No account found with this email or password not set.");
        }

        const isValid = await verifyPassword(password, user.passwordHash);
        if (!isValid) {
          throw new Error("Incorrect password.");
        }

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          image: user.image,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger, session }) {
      if (user) {
        token.id = user.id;
      }
      if (trigger === "update" && session?.name) {
        token.name = session.name;
      }
      return token;
    },
    async session({ session, token }) {
      if (token && session.user) {
        session.user.id = token.id as string;
      }
      return session;
    },
    async redirect({ url, baseUrl }) {
      try {
        const cleanBaseUrl = (baseUrl || "https://workflow.ssh.net.in").replace(/["']/g, "").trim();
        const cleanUrl = (url || "/dashboard").replace(/["']/g, "").trim();

        if (cleanUrl.startsWith("/")) {
          return `${cleanBaseUrl}${cleanUrl}`;
        }

        const withProto = cleanUrl.startsWith("http://") || cleanUrl.startsWith("https://")
          ? cleanUrl
          : `https://${cleanUrl}`;
        const parsed = new URL(withProto);

        if (
          parsed.origin === cleanBaseUrl ||
          parsed.hostname.endsWith("ssh.net.in") ||
          parsed.hostname === "localhost" ||
          parsed.hostname === "127.0.0.1"
        ) {
          return cleanUrl;
        }
        return cleanBaseUrl;
      } catch {
        return "https://workflow.ssh.net.in/dashboard";
      }
    },
  },
};
