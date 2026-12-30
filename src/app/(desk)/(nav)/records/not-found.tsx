import Link from "next/link";
export default function NotFound() {
  return <main className="pg" id="main"><div className="in"><h1>That record isn’t on this desk</h1><p style={{ margin: "12px 0 18px" }}>Check the number. If you started over, the samples have new numbers now, and they are all in the list.</p><p><Link className="btn k" href="/records">Open Decision records</Link></p></div></main>;
}
