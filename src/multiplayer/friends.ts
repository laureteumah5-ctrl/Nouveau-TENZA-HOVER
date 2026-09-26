// Friends, without any server-side store: a request is a friend code in the
// sender's presence (`req`), an acceptance a code in the answerer's presence
// (`acc`). Each player keeps its own list (saved in this browser), so the
// handshake works on every transport and survives disconnections: a request
// stays in the sender's presence until it is answered, and a player keeps
// confirming (`acc`) to friends who still show it as pending.

export interface Friend {
  code: string;
  /** Last pseudo seen (display only). */
  name: string;
}

export interface FriendBook {
  friends: Friend[];
  /** Codes I asked to be friends with, not answered yet. */
  outgoing: string[];
  /** Codes whose requests I declined (not shown again). */
  declined: string[];
}

export interface PeerProfile {
  code: string;
  name: string;
  req: string[];
  acc: string[];
}

export const emptyBook = (): FriendBook => ({ friends: [], outgoing: [], declined: [] });
const isFriend = (b: FriendBook, code: string) => b.friends.some((f) => f.code === code);

/** Requests to me waiting for an answer. */
export function incomingRequests(book: FriendBook, myCode: string, peers: PeerProfile[]): PeerProfile[] {
  const seen = new Set<string>();
  return peers.filter((p) => {
    if (p.code === myCode || seen.has(p.code) || !p.req.includes(myCode)) return false;
    if (isFriend(book, p.code) || book.declined.includes(p.code) || book.outgoing.includes(p.code)) return false;
    seen.add(p.code);
    return true;
  });
}

/**
 * New state of my book after what the others show: my requests they accepted
 * (or that they made to me too) become friendships; names are refreshed.
 * Returns the book and the codes that just became friends.
 */
export function reconcile(book: FriendBook, myCode: string, peers: PeerProfile[]): { book: FriendBook; added: Friend[] } {
  const added: Friend[] = [];
  let friends = book.friends;
  let outgoing = book.outgoing;
  for (const p of peers) {
    if (p.code === myCode) continue;
    if (outgoing.includes(p.code) && (p.acc.includes(myCode) || p.req.includes(myCode))) {
      outgoing = outgoing.filter((c) => c !== p.code);
      if (!friends.some((f) => f.code === p.code)) {
        const f = { code: p.code, name: p.name };
        friends = [...friends, f];
        added.push(f);
      }
    }
    const known = friends.find((f) => f.code === p.code);
    if (known && known.name !== p.name && p.name) friends = friends.map((f) => (f.code === p.code ? { ...f, name: p.name } : f));
  }
  if (friends === book.friends && outgoing === book.outgoing) return { book, added };
  return { book: { ...book, friends, outgoing }, added };
}

/** Send a request (or accept straight away when they already asked). */
export function requestFriend(book: FriendBook, code: string): FriendBook {
  if (isFriend(book, code) || book.outgoing.includes(code)) return book;
  return { ...book, outgoing: [...book.outgoing, code].slice(-16), declined: book.declined.filter((c) => c !== code) };
}

export function acceptFriend(book: FriendBook, code: string, name: string): FriendBook {
  if (isFriend(book, code)) return book;
  return {
    ...book,
    friends: [...book.friends, { code, name }].slice(-200),
    outgoing: book.outgoing.filter((c) => c !== code),
    declined: book.declined.filter((c) => c !== code),
  };
}

export function declineFriend(book: FriendBook, code: string): FriendBook {
  return { ...book, declined: [...book.declined.filter((c) => c !== code), code].slice(-100) };
}

export function removeFriend(book: FriendBook, code: string): FriendBook {
  return { ...book, friends: book.friends.filter((f) => f.code !== code), outgoing: book.outgoing.filter((c) => c !== code) };
}

export function cancelRequest(book: FriendBook, code: string): FriendBook {
  return { ...book, outgoing: book.outgoing.filter((c) => c !== code) };
}

/**
 * What I publish: my pending requests, and acceptances for friends who still
 * show me as pending (they may have been away when I accepted).
 */
export function presenceFriendFields(book: FriendBook, myCode: string, peers: PeerProfile[]): { req: string[]; acc: string[] } {
  const acc = peers.filter((p) => p.req.includes(myCode) && isFriend(book, p.code)).map((p) => p.code);
  return { req: book.outgoing.slice(0, 16), acc: [...new Set(acc)].slice(0, 32) };
}
