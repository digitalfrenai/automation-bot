import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export const metadata: Metadata = {
  title: "Privacy Policy — WordPress Automation",
  description:
    "Privacy policy for the Grok-powered WordPress automation dashboard and its optional social publishing integrations.",
};

export default function PrivacyPolicyPage() {
  const effectiveDate = "December 14, 2025";

  return (
    <div className="mx-auto min-h-screen max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
      <Link
        href="/"
        className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-primary hover:text-primary-hover"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to dashboard
      </Link>

      <header className="mb-8">
        <p className="text-sm font-medium uppercase tracking-wide text-primary">
          Grok WordPress Automation
        </p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">
          Privacy Policy
        </h1>
        <p className="mt-2 text-sm text-muted">Effective date: {effectiveDate}</p>
      </header>

      <article className="guide-prose space-y-6 rounded-2xl border border-border bg-card p-6 text-sm leading-relaxed text-slate-700 shadow-sm sm:p-8">
        <section>
          <h2 className="text-base font-semibold text-slate-900">Overview</h2>
          <p>
            This application is a self-hosted tool that helps operators connect
            their own WordPress site, xAI (Grok) account, and optional social
            platform credentials to generate and publish website content. The
            operator who installs and configures the app controls all credentials
            and business data stored in the deployment.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-slate-900">
            Data we store
          </h2>
          <p>
            Configuration and job data are stored in the app&apos;s database on
            the server where you deploy it (for example SQLite on Railway). This
            may include:
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>WordPress site URL and API credentials you provide</li>
            <li>Hosting / SSH or SFTP details you provide for theme deployment</li>
            <li>xAI API keys and business brief text you enter</li>
            <li>
              Optional social API tokens (X, LinkedIn, Facebook Page, Instagram)
              when you enable Phase 6
            </li>
            <li>Automation logs, draft content, and approval records</li>
          </ul>
          <p>
            We do not operate a separate multi-tenant cloud that aggregates your
            clients&apos; data unless you choose to host the app that way.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-slate-900">
            How data is used
          </h2>
          <p>Information you enter is used only to run automation you request:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Calling the WordPress REST API and hosting APIs you configure</li>
            <li>Calling the xAI API to generate or refine content</li>
            <li>
              Calling Meta, X, or LinkedIn APIs when you supply tokens and
              explicitly publish or schedule social posts
            </li>
          </ul>
        </section>

        <section>
          <h2 className="text-base font-semibold text-slate-900">
            Facebook / Meta (WP Social Test)
          </h2>
          <p>
            If you connect a Facebook Page, you provide a Page access token and
            Page ID. The app uses them solely to publish or validate posts to
            that Page on your instructions. We do not sell Page data. Meta&apos;s
            own terms and policies apply to use of the Graph API.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-slate-900">Retention</h2>
          <p>
            Data remains on your deployment until you delete it, reset the
            database, or remove the hosting instance. You are responsible for
            rotating API tokens and removing credentials when a project ends.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-slate-900">Security</h2>
          <p>
            Protect access to your deployment URL, environment variables, and
            database backups. Treat API keys and Page tokens as secrets. Use
            HTTPS in production.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-slate-900">
            Your rights & contact
          </h2>
          <p>
            Because this is operator-controlled software, questions about data
            held for a specific website should be directed to the business that
            runs the deployment. For the Meta app registration associated with
            this tool, use the contact email listed in the Facebook App
            Dashboard (App settings → Basic).
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-slate-900">Changes</h2>
          <p>
            We may update this policy as features change. The effective date at
            the top of this page will be revised when updates are published.
          </p>
        </section>
      </article>

      <footer className="mt-8 text-center text-xs text-muted">
        <Link href="/" className="font-medium text-primary hover:text-primary-hover">
          Return to the Setup Dashboard
        </Link>
      </footer>
    </div>
  );
}