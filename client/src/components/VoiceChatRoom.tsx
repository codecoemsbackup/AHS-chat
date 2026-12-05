import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Phone, PhoneOff, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getSocket } from "@/lib/socket";

type VoiceRoomType = "channel" | "group" | "dm";

interface VoicePeer {
  socketId: string;
  userId: string;
  displayName: string;
}

interface VoiceSignal {
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

interface VoiceRoomProps {
  roomType: VoiceRoomType;
  roomId: string;
}

const ICE_SERVERS: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];

export default function VoiceChatRoom({ roomType, roomId }: VoiceRoomProps) {
  const [joining, setJoining] = useState(false);
  const [joined, setJoined] = useState(false);
  const [muted, setMuted] = useState(false);
  const [peers, setPeers] = useState<VoicePeer[]>([]);
  const [error, setError] = useState<string | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const connectionsRef = useRef(new Map<string, RTCPeerConnection>());
  const pendingCandidatesRef = useRef(new Map<string, RTCIceCandidateInit[]>());
  const audioElementsRef = useRef(new Map<string, HTMLAudioElement>());
  const creatingOffersRef = useRef(new Set<string>());
  const attemptRef = useRef(0);

  const removePeer = (socketId: string) => {
    const connection = connectionsRef.current.get(socketId);
    if (connection) {
      connection.onconnectionstatechange = null;
      connection.close();
    }
    connectionsRef.current.delete(socketId);
    pendingCandidatesRef.current.delete(socketId);
    creatingOffersRef.current.delete(socketId);
    const audio = audioElementsRef.current.get(socketId);
    if (audio) {
      audio.srcObject = null;
      audio.remove();
      audioElementsRef.current.delete(socketId);
    }
    setPeers((current) => current.filter((peer) => peer.socketId !== socketId));
  };

  const closeConnections = () => {
    for (const socketId of Array.from(connectionsRef.current.keys())) removePeer(socketId);
    connectionsRef.current.clear();
    setPeers([]);
  };

  const stopLocalStream = () => {
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    setMuted(false);
  };

  const leaveVoice = (notifyServer: boolean) => {
    attemptRef.current += 1;
    const socket = getSocket();
    if (notifyServer && socket.connected) socket.emit("voice:leave");
    closeConnections();
    stopLocalStream();
    setJoining(false);
    setJoined(false);
  };

  const addPeerConnection = (peer: VoicePeer): RTCPeerConnection => {
    const current = connectionsRef.current.get(peer.socketId);
    if (current) return current;

    const connection = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    connectionsRef.current.set(peer.socketId, connection);
    const localStream = localStreamRef.current;
    localStream?.getTracks().forEach((track) => connection.addTrack(track, localStream));
    connection.onicecandidate = ({ candidate }) => {
      if (candidate) {
        getSocket().emit("voice:signal", {
          roomType,
          roomId,
          toSocketId: peer.socketId,
          candidate: candidate.toJSON(),
        });
      }
    };
    connection.ontrack = ({ streams }) => {
      const stream = streams[0];
      if (!stream) return;
      let audio = audioElementsRef.current.get(peer.socketId);
      if (!audio) {
        audio = new Audio();
        audio.autoplay = true;
        audioElementsRef.current.set(peer.socketId, audio);
      }
      audio.srcObject = stream;
      void audio.play().catch(() => {
        setError("Audio playback was blocked. Check this site’s sound permissions.");
      });
    };
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === "failed" || connection.connectionState === "closed") {
        removePeer(peer.socketId);
      }
    };
    return connection;
  };

  const connectToPeer = async (peer: VoicePeer, shouldOffer: boolean) => {
    const connection = addPeerConnection(peer);
    setPeers((current) => current.some((item) => item.socketId === peer.socketId)
      ? current.map((item) => item.socketId === peer.socketId ? peer : item)
      : [...current, peer]);
    if (
      !shouldOffer ||
      connection.signalingState !== "stable" ||
      creatingOffersRef.current.has(peer.socketId)
    ) return;
    creatingOffersRef.current.add(peer.socketId);
    try {
      const offer = await connection.createOffer();
      await connection.setLocalDescription(offer);
      getSocket().emit("voice:signal", {
        roomType,
        roomId,
        toSocketId: peer.socketId,
        description: connection.localDescription?.toJSON(),
      });
    } finally {
      creatingOffersRef.current.delete(peer.socketId);
    }
  };

  useEffect(() => {
    const socket = getSocket();
    const inThisRoom = (event: { roomType?: string; roomId?: string }) =>
      event.roomType === roomType && event.roomId === roomId;

    const handleJoined = (event: { roomType: VoiceRoomType; roomId: string; peers: VoicePeer[] }) => {
      if (!inThisRoom(event)) return;
      const socketId = socket.id;
      if (!socketId) return;
      setJoined(true);
      setJoining(false);
      setError(null);
      for (const peer of event.peers) {
        void connectToPeer(peer, socketId.localeCompare(peer.socketId) > 0).catch((cause: unknown) => {
          console.error("Could not establish a voice connection", cause);
          setError("Could not connect to everyone in voice. Try leaving and joining again.");
        });
      }
    };
    const handlePeerJoined = (event: { roomType: VoiceRoomType; roomId: string; peer: VoicePeer }) => {
      if (!inThisRoom(event)) return;
      const socketId = socket.id;
      if (!socketId) return;
      void connectToPeer(event.peer, socketId.localeCompare(event.peer.socketId) > 0).catch(
        (cause: unknown) => {
          console.error("Could not establish a voice connection", cause);
          setError("Could not connect to everyone in voice. Try leaving and joining again.");
        },
      );
    };
    const handlePeerLeft = (event: { roomType: VoiceRoomType; roomId: string; socketId: string }) => {
      if (inThisRoom(event)) removePeer(event.socketId);
    };
    const handleSignal = async (
      event: { roomType: VoiceRoomType; roomId: string; fromSocketId: string; from: VoicePeer } & VoiceSignal,
    ) => {
      if (!inThisRoom(event)) return;
      try {
        const connection = addPeerConnection(event.from);
        setPeers((current) => current.some((peer) => peer.socketId === event.fromSocketId)
          ? current
          : [...current, event.from]);
        if (event.description) {
          await connection.setRemoteDescription(event.description);
          const pendingCandidates = pendingCandidatesRef.current.get(event.fromSocketId) || [];
          pendingCandidatesRef.current.delete(event.fromSocketId);
          for (const candidate of pendingCandidates) {
            await connection.addIceCandidate(candidate);
          }
          if (event.description.type === "offer") {
            const answer = await connection.createAnswer();
            await connection.setLocalDescription(answer);
            socket.emit("voice:signal", {
              roomType,
              roomId,
              toSocketId: event.fromSocketId,
              description: connection.localDescription?.toJSON(),
            });
          }
        } else if (event.candidate) {
          if (connection.remoteDescription) {
            await connection.addIceCandidate(event.candidate);
          } else {
            const pending = pendingCandidatesRef.current.get(event.fromSocketId) || [];
            pending.push(event.candidate);
            pendingCandidatesRef.current.set(event.fromSocketId, pending);
          }
        }
      } catch (cause) {
        console.error("Could not process voice signaling data", cause);
        setError("Voice connection failed. Try leaving and joining again.");
      }
    };
    const handleVoiceError = (event: { message: string; roomType?: string; roomId?: string }) => {
      if (event.roomType && event.roomId && !inThisRoom(event)) return;
      const { message } = event;
      setError(message);
      leaveVoice(false);
    };
    const handleDisconnect = () => {
      leaveVoice(false);
      setError("Connection lost. Rejoin voice when you’re back online.");
    };

    socket.on("voice:joined", handleJoined);
    socket.on("voice:peer-joined", handlePeerJoined);
    socket.on("voice:peer-left", handlePeerLeft);
    socket.on("voice:signal", handleSignal);
    socket.on("voice:error", handleVoiceError);
    socket.on("disconnect", handleDisconnect);
    return () => {
      socket.off("voice:joined", handleJoined);
      socket.off("voice:peer-joined", handlePeerJoined);
      socket.off("voice:peer-left", handlePeerLeft);
      socket.off("voice:signal", handleSignal);
      socket.off("voice:error", handleVoiceError);
      socket.off("disconnect", handleDisconnect);
      leaveVoice(true);
    };
  }, [roomType, roomId]);

  const joinVoice = async () => {
    if (joining || joined) return;
    const socket = getSocket();
    if (!socket.connected) {
      setError("Chat is reconnecting. Wait a moment, then try joining voice again.");
      return;
    }
    setJoining(true);
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setJoining(false);
      setError("Voice chat requires a secure connection and a browser with microphone support.");
      return;
    }
    const attempt = ++attemptRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (attempt !== attemptRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      localStreamRef.current = stream;
      socket.emit("voice:join", { roomType, roomId });
    } catch (cause) {
      setJoining(false);
      const message = cause instanceof Error && cause.name === "NotAllowedError"
        ? "Allow microphone access in your browser to join voice."
        : cause instanceof Error && cause.name === "NotFoundError"
          ? "No microphone was found on this device."
          : cause instanceof Error
            ? cause.message
            : "Could not access your microphone.";
      setError(message);
    }
  };

  const toggleMute = () => {
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setMuted(!track.enabled);
  };

  return (
    <div className="relative flex shrink-0 items-center gap-1.5">
      {joined ? (
        <>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={toggleMute}
            aria-label={muted ? "Unmute microphone" : "Mute microphone"}
            title={muted ? "Unmute microphone" : "Mute microphone"}
          >
            {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="icon"
            onClick={() => leaveVoice(true)}
            aria-label="Leave voice chat"
            title="Leave voice chat"
          >
            <PhoneOff className="h-4 w-4" />
          </Button>
        </>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={joining}
          onClick={() => void joinVoice()}
          aria-label="Join voice chat"
        >
          <Phone className="h-4 w-4" />
          <span className="hidden sm:inline">{joining ? "Joining..." : "Join voice"}</span>
        </Button>
      )}
      {joined && (
        <span
          className="max-w-20 truncate text-[10px] text-muted-foreground sm:max-w-36 sm:text-xs"
          title={["You", ...peers.map((peer) => peer.displayName)].join(", ")}
          aria-label={`You and ${peers.length} other ${peers.length === 1 ? "person" : "people"} in voice`}
        >
          <Users className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
          {peers.length + 1} in voice
        </span>
      )}
      {error && (
        <span
          className="absolute right-0 top-full z-50 mt-1 max-w-[min(20rem,80vw)] rounded-md border border-destructive/30 bg-background px-3 py-2 text-xs text-destructive shadow-lg"
          role="alert"
        >
          {error}
        </span>
      )}
    </div>
  );
}
