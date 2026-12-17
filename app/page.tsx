import Link from 'next/link';
import { Shell } from '@/components/Shell';
import { JoinByCode, ResumeLocal } from './landing-client';

export default function Landing() {
  return (
    <Shell fanNotice>
      <div className="center-screen">
        <div className="stack-lg">
          <p className="eyebrow">A game for two</p>
          <h1 className="title">
            Not really
            <br />
            strangers
          </h1>
          <p className="lede">Take turns asking each other the questions you’ve been meaning to ask. Three rounds, from first impressions to the deep end.</p>
        </div>
        <div className="stack">
          <Link href="/create" className="btn btn-primary">
            Create a room
          </Link>
          <Link href="/play?new=1" className="btn btn-secondary">
            Pass the phone (one device)
          </Link>
          <ResumeLocal />
        </div>
        <div className="stack">
          <p className="divider">Have a code?</p>
          <JoinByCode />
        </div>
      </div>
    </Shell>
  );
}
