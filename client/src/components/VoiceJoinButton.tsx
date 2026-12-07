import { Headphones, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { VoiceRoomType } from "@/components/VoiceChatRoom";

export interface VoiceRoomTarget {
  roomType: VoiceRoomType;
  roomId: string;
  roomLabel: string;
}

interface VoiceJoinButtonProps {
  target: VoiceRoomTarget;
  activeRoom: VoiceRoomTarget | null;
  onJoin: (target: VoiceRoomTarget) => void;
}

export default function VoiceJoinButton({
  target,
  activeRoom,
  onJoin,
}: VoiceJoinButtonProps) {
  const isConnected = activeRoom?.roomType === target.roomType &&
    activeRoom.roomId === target.roomId;

  return (
    <Button
      type="button"
      variant={isConnected ? "secondary" : "outline"}
      size="sm"
      disabled={isConnected}
      onClick={() => onJoin(target)}
      aria-label={isConnected ? `Connected to ${target.roomLabel}` : `Join ${target.roomLabel}`}
    >
      {target.roomType === "channel" ? (
        <Headphones className="h-4 w-4" />
      ) : (
        <Phone className="h-4 w-4" />
      )}
      <span className="hidden sm:inline">
        {isConnected ? "Connected" : activeRoom ? "Switch call" : "Join voice"}
      </span>
    </Button>
  );
}
