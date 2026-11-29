import type { RulesTemplate } from '@/lib/types';
import styles from './rules.module.css';

/** Renders already-substituted rules. Used by the rules page, the lobby and the "?" overlay. */
export function RulesView({ rules, headingLevel = 2 }: { rules: RulesTemplate; headingLevel?: 2 | 3 }) {
  const H = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <div>
      {rules.sections.map((section, i) => (
        <section key={i} className={styles.section}>
          <H className={styles.sectionTitle}>{section.title}</H>
          <ol className={styles.list}>
            {section.items.map((item, j) => (
              <li key={j}>{item}</li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
