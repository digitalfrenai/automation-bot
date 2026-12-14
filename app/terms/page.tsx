import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export const metadata: Metadata = {
  title: "Terms of Service — WordPress Automation",
  description:
    "Terms of service for the Grok-powered WordPress automation dashboard.",
};

export default function TermsOfServicePage() {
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
          Terms of Service
        </h1>
        <p className="mt-2 text-sm text-muted">Effective date: {effectiveDate}</p>
      </header>

      <article className="guide-prose space-y-6 rounded-2xl border border-border bg-card p-6 text-sm leading-relaxed text-slate-700 shadow-sm sm:p-8">
        <section>
          <h2 className="text-base font-semibold text-slate-900">Agreement</h2>
          <p>
            By accessing or operating a deployment of this software, you agree to
            use it only for lawful purposes and in line with the terms of every
            third-party service you connect (WordPress hosting, xAI, Meta,
            LinkedIn, X, and others).
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-slate-900">The service</h2>
          <p>
            This is operator-controlled automation software, not a hosted SaaS
            product offered to the public by default. The person or business that
            deploys and configures the app is responsible for who may access it,
            what content is generated, and what is published to client websites
            or social accounts.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-slate-900">
            Your responsibilities
          </h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              Provide accurate credentials and obtain permission from site and
              Page owners before publishing
            </li>
            <li>
              Comply with copyright, advertising, and platform rules for all
              generated content
            </li>
            <li>
              Keep API keys, tokens, and hosting credentials secure and rotate
              them when staff or contractors change
            </li>
            <li>
              Review AI-generated drafts when approval mode is enabled before
              going live
            </li>
          </ul>
        </section>

        <section>
          <h2 className="text-base font-semibold text-slate-900">
            Third-party services
          </h2>
          <p>
            The app sends data you configure to external APIs. Those providers
            have their own terms and privacy policies. You are responsible for
            App Review, Live mode, and token permissions for any Meta app used
            with Facebook or Instagram publishing.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-slate-900">
            Disclaimer
          </h2>
          <p>
            The software is provided &quot;as is&quot; without warranty. Automated
            content may contain errors. Operators should verify important legal,
            medical, financial, or safety claims before publication. We are not
            liable for downtime, data loss, account restrictions, or damages
            arising from misuse or misconfiguration of a self-hosted deployment.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-slate-900">Changes</h2>
          <p>
            These terms may be updated when the application changes. Continued
            use after the effective date is updated constitutes acceptance of the
            revised terms.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-slate-900">Contact</h2>
          <p>
            For questions about a specific deployment, contact the business
            operating that instance. For the Meta app registration, use the
            contact email in Facebook App settings → Basic.
          </p>
          <p>
            See also our{" "}
            <Link href="/privacy" className="font-medium text-primary hover:text-primary-hover">
              Privacy Policy
            </Link>
            .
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