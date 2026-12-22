/** Where the app is served, for links to send: this page's address without its place in the app. */
const app = () => location.origin + location.pathname

/** Opens the demo for somebody the fund does not know yet. */
export const demoLink = () => `${app()}#/demo`

/** The sign-in screen with the login filled in. */
export const signInLink = (login: string) => `${app()}#/signin?login=${encodeURIComponent(login)}`

/**
 * What the owner sends a visitor who became a client; reword it here. The temporary password is never in it: it goes by another way,
 * so that whoever reads one of the two cannot sign in.
 */
export const invitation = ({ name, login }: { name: string; login: string }) => ({
  subject: 'Your sign-in to Beyond Hedge Fund',
  text: `Hello ${name},

You tried the demo of Beyond Hedge Fund, and your own sign-in is ready:
${signInLink(login)}

Your login: ${login}
Your temporary password comes separately. The first time, you choose a password of your own and add a code app.

If you did not ask for this, please tell us.`,
})

/** Opens the owner's mail program with the invitation in it. A stranger typed the address, so nothing in it may add to the link. */
export const mailto = (email: string, { subject, text }: ReturnType<typeof invitation>) =>
  `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text.replace(/\n/g, '\r\n'))}`
