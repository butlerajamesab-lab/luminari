import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { WhenOpen } from "@/components/WhenOpen";

export function JobBoardClosed({ onClose }: { onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Job Board</DialogTitle>
          <DialogDescription>For finding work and training.</DialogDescription>
        </DialogHeader>
        <WhenOpen part="job_board">{null}</WhenOpen>
      </DialogContent>
    </Dialog>
  );
}
