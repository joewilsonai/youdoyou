import type { ReactNode } from "react";
import { ArrowLeft, ArrowRight, ArrowUp } from "lucide-react";
import Link from "next/link";
import styles from "./LegalPage.module.css";

const documents = {
  privacy: { title: "Privacy notice", link: "Privacy" },
  terms: { title: "Terms of use", link: "Terms" },
};

interface LegalPageProps {
  page: keyof typeof documents;
  introduction: string;
  children: ReactNode;
}

export function LegalPage({ page, introduction, children }: LegalPageProps) {
  const related = page === "privacy" ? "terms" : "privacy";

  return (
    <div className={styles.document} id="top">
      <a className={styles.skip} href="#content">
        Skip to content
      </a>
      <nav aria-label="YouDoYou">
        <Link href="/" prefetch={false}>
          <ArrowLeft size={17} aria-hidden="true" />
          Back to YouDoYou
        </Link>
        <Link href={`/${related}`} prefetch={false}>
          {documents[related].link}
          <ArrowRight size={17} aria-hidden="true" />
        </Link>
      </nav>
      <main id="content" tabIndex={-1}>
        <header>
          <span className="font-mono">Draft for the public preview</span>
          <h1 className="font-display">{documents[page].title}</h1>
          <p>{introduction}</p>
        </header>
        {children}
      </main>
      <footer>
        <Link href="/" prefetch={false}>
          <ArrowLeft size={17} aria-hidden="true" />
          Back to YouDoYou
        </Link>
        <a href="#top">
          Back to top
          <ArrowUp size={17} aria-hidden="true" />
        </a>
      </footer>
    </div>
  );
}
