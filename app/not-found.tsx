import Link from 'next/link';
import { Shell } from '@/components/Shell';

export default function NotFound() {
  return (
    <Shell>
      <div className="center-screen">
        <div className="stack">
          <h1 className="title-sm">Room not found</h1>
          <p className="lede">That link doesn’t lead anywhere. Check the code or start a new room.</p>
        </div>
        <Link href="/" className="btn btn-primary">
          Back to start
        </Link>
      </div>
    </Shell>
  );
}
