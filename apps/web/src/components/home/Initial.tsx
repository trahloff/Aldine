/** A person's first initial in a small circle: who a row in Needs your attention is from. */
export function Initial({ name }: { name: string }) {
  const letter = Array.from(name.trim())[0]?.toLocaleUpperCase() ?? '?';
  return <span className="attention__initial" aria-hidden="true">{letter}</span>;
}
