/** Tells the operator what a copied login can do to the other bot. */
export const LOGIN_RISK = "Both bots then share one session. Some sites sign one of them out.";

/** The label of each field of the password card. */
export const CREDENTIAL_LABELS = {
  username: "Username or email",
  password: "Password",
  code: "One-time code",
} as const;
