import Link from "next/link";
import { ToolIcon } from "@/components/ToolIcon";
import { toolGroups, tools } from "@/lib/tools";
import { HomeDrop } from "./HomeDrop";
import styles from "./page.module.css";

export default function HomePage() {
  return (
    <>
      <div className={styles.intro}>
        <h1>Choose a PDF tool</h1>
        <p>Your files stay on this computer.</p>
      </div>
      <HomeDrop />
      {toolGroups.map((group) => (
        <section key={group} className={styles.group} aria-label={group}>
          <h2>{group}</h2>
          <ul className={styles.tools}>
            {tools
              .filter((tool) => tool.group === group)
              .map((tool) => (
                <li key={tool.id} className={tool.ready ? styles.tool : styles.toolNotReady}>
                  <ToolIcon id={tool.id} />
                  <div>
                    {tool.ready ? (
                      <Link href={`/tools/${tool.id}`} className={styles.name}>
                        {tool.name}
                      </Link>
                    ) : (
                      <span className={styles.name}>{tool.name}</span>
                    )}
                    <p className={styles.description}>{tool.description}</p>
                    {!tool.ready && <p className={styles.status}>Not ready yet</p>}
                  </div>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </>
  );
}
