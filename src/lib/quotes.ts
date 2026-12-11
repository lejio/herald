export type Quote = {
  text: string;
  author: string;
};

const FALLBACK: Quote[] = [
  {
    text: "The secret of getting ahead is getting started.",
    author: "Mark Twain",
  },
  {
    text: "It does not matter how slowly you go as long as you do not stop.",
    author: "Confucius",
  },
  {
    text: "Action is the foundational key to all success.",
    author: "Pablo Picasso",
  },
  {
    text: "Well begun is half done.",
    author: "Aristotle",
  },
  {
    text: "Fortune favors the bold.",
    author: "Virgil",
  },
  {
    text: "Do what you can, with what you have, where you are.",
    author: "Theodore Roosevelt",
  },
  {
    text: "The best way out is always through.",
    author: "Robert Frost",
  },
  {
    text: "Start where you are. Use what you have. Do what you can.",
    author: "Arthur Ashe",
  },
];

function daySeed() {
  const d = new Date();
  return d.getFullYear() * 1000 + (d.getMonth() + 1) * 50 + d.getDate();
}

export function fallbackQuote(seed = daySeed()): Quote {
  return FALLBACK[Math.abs(seed) % FALLBACK.length];
}

/**
 * Fetch a random quote. Falls back to a curated local list when the network
 * or API is unavailable.
 */
export async function fetchQuote(signal?: AbortSignal): Promise<Quote> {
  try {
    const res = await fetch("https://api.quotable.io/random?maxLength=120", {
      signal,
    });
    if (!res.ok) return fallbackQuote();
    const data = (await res.json()) as { content?: string; author?: string };
    if (!data.content) return fallbackQuote();
    return {
      text: data.content,
      author: data.author || "Unknown",
    };
  } catch {
    return fallbackQuote();
  }
}
