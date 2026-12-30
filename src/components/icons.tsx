const P = {
  today: "M4 10h16M4 10v9h16v-9M4 10l2.5-5h11L20 10M9 14h6",
  submissions: "M4 7h6l2 2h8v10H4zM8 13h8M8 16h5",
  records: "M6 4h12v16H6zM9.5 9l1.5 1.5L14.5 7M9 14h6M9 17h4",
  guide: "M12 21a9 9 0 100-18 9 9 0 000 18zM15.5 8.5l-2 5-5 2 2-5z",
  ask: "M11 18a7 7 0 100-14 7 7 0 000 14zM16 16l4 4",
  sun: "M12 16a4 4 0 100-8 4 4 0 000 8zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4",
};
export type IconName = keyof typeof P;
export const Icon = ({ name }: { name: IconName }) => <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={P[name]} /></svg>;
export const Mark = () => <svg className="mark" viewBox="0 0 28 28" aria-hidden><rect width="28" height="28" rx="8" fill="var(--accent)" /><path d="M7 9.5h5l2 2h7V20H7z" fill="none" stroke="var(--on-accent)" strokeWidth="1.8" strokeLinejoin="round" /><path d="M11 15.6l2 2 4-4" fill="none" stroke="var(--on-accent)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
