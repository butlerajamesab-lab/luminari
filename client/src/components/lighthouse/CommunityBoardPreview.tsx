import { useAuth } from "@/core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { COMMUNITY_BOARD_CLOSED_MESSAGE, COMMUNITY_BOARD_OPEN } from "@shared/community-board";

const PREVIEW_LIMIT = 4;

/** Shows real posts from the Community Board, or says plainly that there are none to show. */
export function CommunityBoardPreview() {
  return COMMUNITY_BOARD_OPEN ? <OpenBoardPreview /> : <PreviewNote>{COMMUNITY_BOARD_CLOSED_MESSAGE}</PreviewNote>;
}

export function OpenBoardPreview() {
  const { isAuthenticated: is_signed_in } = useAuth();
  const posts_query = trpc.lighthouse.posts.list.useQuery(
    { status: "active", limit: PREVIEW_LIMIT },
    { refetchOnWindowFocus: false, retry: false },
  );

  if (posts_query.isLoading) return <PreviewNote>Loading posts...</PreviewNote>;
  if (posts_query.isError) {
    return (
      <PreviewNote>
        {is_signed_in ? "The board can't be read right now. Please try again." : "Sign in to see the Community Board."}
      </PreviewNote>
    );
  }
  const posts = posts_query.data ?? [];
  if (posts.length === 0) return <PreviewNote>No posts yet.</PreviewNote>;

  return (
    <ul className="space-y-2.5">
      {posts.map((post) => (
        <li key={post.id} className="rounded-md bg-white/[0.02] p-2">
          <p className="line-clamp-2 text-xs leading-relaxed text-[#f5edd6]">{post.title}</p>
          <p className="mt-0.5 text-[10px] text-[#b5aa98]">{new Date(post.createdAt).toLocaleDateString()}</p>
        </li>
      ))}
    </ul>
  );
}

function PreviewNote({ children }: { children: string }) {
  return <p className="p-2 text-xs leading-relaxed text-[#f5edd6]">{children}</p>;
}
