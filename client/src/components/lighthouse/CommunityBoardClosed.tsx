import { Link } from "wouter";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { COMMUNITY_BOARD_CLOSED_MESSAGE } from "@shared/community-board";

export function CommunityBoardClosed({ onClose }: { onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Community Board</DialogTitle>
          <DialogDescription>{COMMUNITY_BOARD_CLOSED_MESSAGE} You can't post or read posts here for now.</DialogDescription>
        </DialogHeader>
        <Link
          href="/find-help"
          className="flex min-h-11 w-fit items-center rounded-md border border-border px-4 py-2 font-medium underline-offset-4 hover:underline"
        >
          Find help near you now
        </Link>
      </DialogContent>
    </Dialog>
  );
}
