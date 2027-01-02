/** Opens Ask Boogie from anywhere, with a question ready to send if there is one. */
export const ASK_EVENT = "ask-boogie"
export const askBoogie = (text = "") => window.dispatchEvent(new CustomEvent<string>(ASK_EVENT, { detail: text }))
