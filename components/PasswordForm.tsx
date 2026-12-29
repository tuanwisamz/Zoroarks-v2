"use client";

import { useId, useState } from "react";
import { problems } from "@/lib/messages";
import { Button } from "./Button";
import { Message } from "./Message";
import styles from "./PasswordForm.module.css";

interface PasswordFormProps {
  fileName: string;
  wrong: boolean;
  checking: boolean;
  onUnlock: (password: string) => void;
}

export function PasswordForm({ fileName, wrong, checking, onUnlock }: PasswordFormProps) {
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const id = useId();
  return (
    <Message kind="lock" title="This file is locked.">
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (password && !checking) onUnlock(password);
        }}
      >
        <label htmlFor={id}>
          Password<span className="visually-hidden"> for {fileName}</span>
        </label>
        <div className={styles.row}>
          <input
            id={id}
            type={shown ? "text" : "password"}
            value={password}
            // Asks the browser not to offer to save it.
            autoComplete="off"
            spellCheck={false}
            aria-invalid={wrong}
            aria-describedby={`${id}-note${wrong ? ` ${id}-wrong` : ""}`}
            onChange={(event) => setPassword(event.target.value)}
          />
          <Button aria-pressed={shown} onClick={() => setShown(!shown)}>
            {shown ? "Hide" : "Show"}
          </Button>
          <Button type="submit" look="main" disabled={!password || checking}>
            {checking ? "Checking" : "Unlock"}
          </Button>
        </div>
      </form>
      {wrong && (
        <p id={`${id}-wrong`} className={styles.wrong}>
          <strong>{problems["wrong-password"].cause}</strong> {problems["wrong-password"].next}
        </p>
      )}
      <p id={`${id}-note`}>The new file will not be protected by a password.</p>
    </Message>
  );
}
