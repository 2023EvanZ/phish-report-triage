// "Did you already do anything with it?" on the reporter's portal panel. The reporter picks
// what happened and gets plain advice for that case right away, plus a sentence to paste into
// a comment so the help desk gets the facts it needs (what, roughly when). The choice itself
// is not saved or sent: the panel says so, and the reporter posts the comment themselves.
// Advice never asks for a password or code, and never says the reporter has been hacked:
// clicking alone usually isn't enough. Pure, for tests.

export type Interaction = "nothing" | "clicked" | "entered" | "opened" | "replied";

export const INTERACTIONS: { value: Interaction; label: string }[] = [
  { value: "nothing", label: "Nothing: I only received it" },
  { value: "clicked", label: "I clicked a link" },
  { value: "entered", label: "I entered a password or code" },
  { value: "opened", label: "I opened or downloaded an attachment" },
  { value: "replied", label: "I replied, called a number or sent something" },
];

export interface Guidance {
  /** Act now, and tell the help desk straight away. */
  urgent: boolean;
  steps: string[];
  /** A safety reminder shown after the steps. */
  note?: string;
  /** A sentence to paste into a comment; absent when there's nothing to report. */
  commentText?: string;
}

const NEVER_SHARE = "Never put a password or code in a comment: the help desk will never ask for it.";

const GUIDANCE: Record<Interaction, Guidance> = {
  nothing: {
    urgent: false,
    steps: ["Good. Delete the email and don't open it again. There's nothing else you need to do."],
  },
  clicked: {
    urgent: false,
    steps: [
      "Clicking a link alone usually isn't enough to do harm. Close the page if it's still open, and don't enter anything on it.",
      "Let the help desk know in a comment on this request, so they can check.",
    ],
    commentText: "I clicked the link in this email at about [time]. I didn't enter anything on the page.",
  },
  entered: {
    urgent: true,
    steps: [
      "Change that password now, on the real website or app: type its address yourself rather than using the email's link. If you use the same password anywhere else, change it there too.",
      "Tell the help desk right away in a comment on this request: they may need to sign you out everywhere.",
    ],
    note: NEVER_SHARE,
    commentText: "I entered my password (or a code) on the page this email linked to, at about [time]. I have / haven't changed it since.",
  },
  opened: {
    urgent: true,
    steps: [
      "Disconnect that device from the network (turn off Wi-Fi or unplug the cable), and don't use it for work until the help desk says it's safe.",
      "Tell the help desk right away in a comment on this request.",
    ],
    commentText: "I opened the attachment from this email on my [laptop / phone] at about [time]. I have disconnected it from the network.",
  },
  replied: {
    urgent: true,
    steps: [
      "Don't reply again or call back. If you sent money or payment details, contact your bank as well.",
      "Tell the help desk in a comment on this request what you sent or said.",
    ],
    note: NEVER_SHARE,
    commentText: "I replied to this email (or called the number in it) at about [time]. I shared: [what you sent or said, but never a password or code].",
  },
};

export const NOT_SENT_NOTE = "Your choice here isn't sent anywhere. To tell the help desk, paste the text into a comment on this request.";

export const guidanceFor = (choice: Interaction): Guidance => GUIDANCE[choice];
export const isInteraction = (v: unknown): v is Interaction => typeof v === "string" && v in GUIDANCE;
