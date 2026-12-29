import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { apiServer } from "@/lib/api-server";
import { createClient } from "@/lib/supabase/server";
import Header from "./ui/header";
import Feed from "./feed";
import NightsStrip from "./nights-strip";
import Avatar from "./ui/avatar";
import Landing from "./landing";

const TAGLINE = "A drink diary you share with friends.";

// What a pasted link shows. Share images need a full URL, and the site's
// address is not configured anywhere, so it is read from the request.
export async function generateMetadata(): Promise<Metadata> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? "http";
  return {
    metadataBase: new URL(`${proto}://${host}`),
    description: TAGLINE,
    openGraph: {
      type: "website",
      siteName: "Nomikai",
      title: "Nomikai",
      description: TAGLINE,
      url: "/",
      images: [{ url: "/og", width: 1200, height: 630, alt: `Nomikai. ${TAGLINE}` }],
    },
    twitter: { card: "summary_large_image" },
  };
}

export default async function Home(props: PageProps<"/">) {
  // Email-link redirects can land on "/" when the redirect allow-list falls
  // back to the site URL; hand the code to the confirm route.
  const { code } = await props.searchParams;
  if (typeof code === "string") redirect(`/auth/confirm?code=${code}`);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return <Landing />;

  const profile = await apiServer<{
    username: string;
    avatar_src: string | null;
  } | null>("/me");
  if (!profile) redirect("/onboarding");

  return (
    <main className="feed-home flex flex-1 flex-col">
      <div className="feed-mobile-header">
        <Header
          right={
            <nav className="flex items-baseline gap-3 text-13 font-extrabold">
              <Link href="/log" className="!text-[inherit] no-underline">
                Log
              </Link>
              <Link href="/board" className="!text-[inherit] no-underline">
                Board
              </Link>
              <Link href="/friends" className="!text-[inherit] no-underline">
                Friends
              </Link>
              <Link
                href={`/u/${profile.username}`}
                className="flex items-center gap-1.5 !text-[inherit] no-underline"
              >
                <Avatar
                  src={profile.avatar_src}
                  username={profile.username}
                  size={5}
                />
                {profile.username}
              </Link>
            </nav>
          }
        />
      </div>
      <section className="feed-timeline" aria-label="Drink logs">
        <NightsStrip />
        <Link href="/collection" className="block border-b border-divider px-4 py-3 text-13 font-bold lg:mb-6 lg:px-0">
          My collection · Want to try, Passport &amp; Bingo
        </Link>
        <div className="feed-title hidden">
          <div>
            <h1 className="text-26">Drink logs</h1>
            <p className="mt-1 text-13 opacity-60">
              Your drinks. Your friends. Good nights.
            </p>
          </div>
          <Link href="/log" className="btn btn-primary">
            Log a drink
          </Link>
        </div>
        <Feed viewerId={user.id} />
      </section>
      <aside className="feed-profile hidden" aria-label="Your profile">
        <Link
          href={`/u/${profile.username}`}
          className="flex items-center gap-3 !text-[inherit] no-underline"
        >
          <Avatar
            src={profile.avatar_src}
            username={profile.username}
            size={14}
          />
          <div className="min-w-0">
            <p className="truncate font-extrabold">{profile.username}</p>
            <p className="text-13 opacity-60">View your profile</p>
          </div>
        </Link>
        <div className="mt-8 border-t border-divider pt-6">
          <h3 className="text-15">Better with friends.</h3>
          <p className="mt-2 text-13 opacity-70">
            Invite your people and keep up with what they’re drinking.
          </p>
          <Link href="/friends" className="btn btn-ghost mt-3 text-13">
            Find friends
          </Link>
        </div>
        <p className="mt-10 text-xs opacity-45">
          Nomikai · Make a night of it.
        </p>
      </aside>
    </main>
  );
}
