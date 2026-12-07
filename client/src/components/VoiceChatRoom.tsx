import { useEffect, useRef, useState } from "react";
import {
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Users,
  Video,
  VideoOff,
  Volume2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { getSocket } from "@/lib/socket";

export type VoiceRoomType = "channel" | "group" | "dm";

interface VoicePeer {
  socketId: string;
  userId: string;
  displayName: string;
}

interface VoiceSenders {
  audio: RTCRtpSender;
  camera: RTCRtpSender;
  screen: RTCRtpSender;
}

interface RemoteVideo {
  socketId: string;
  displayName: string;
  kind: "camera" | "screen";
  stream: MediaStream;
}

interface VoiceSignal {
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

interface VoiceRoomProps {
  roomType: VoiceRoomType;
  roomId: string;
  roomLabel: string;
  autoJoin?: boolean;
  onLeave?: () => void;
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  ...(import.meta.env.VITE_TURN_URL &&
  import.meta.env.VITE_TURN_USERNAME &&
  import.meta.env.VITE_TURN_CREDENTIAL
    ? [{
        urls: import.meta.env.VITE_TURN_URL,
        username: import.meta.env.VITE_TURN_USERNAME,
        credential: import.meta.env.VITE_TURN_CREDENTIAL,
      }]
    : []),
];

function VideoPreview({ stream, label }: { stream: MediaStream; label: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = stream;
  }, [stream]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted
      aria-label={label}
      className="max-h-48 w-full rounded-md bg-black object-contain"
    />
  );
}

export default function VoiceChatRoom({
  roomType,
  roomId,
  roomLabel,
  autoJoin = false,
  onLeave,
}: VoiceRoomProps) {
  const [joining, setJoining] = useState(false);
  const [joined, setJoined] = useState(false);
  const [muted, setMuted] = useState(false);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [socketConnected, setSocketConnected] = useState(getSocket().connected);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [peers, setPeers] = useState<VoicePeer[]>([]);
  const [remoteVideos, setRemoteVideos] = useState<RemoteVideo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const connectionsRef = useRef(new Map<string, RTCPeerConnection>());
  const sendersRef = useRef(new Map<string, VoiceSenders>());
  const senderSetupRef = useRef(new Map<string, Promise<void>>());
  const peersRef = useRef(new Map<string, VoicePeer>());
  const pendingCandidatesRef = useRef(new Map<string, RTCIceCandidateInit[]>());
  const audioElementsRef = useRef(new Map<string, HTMLAudioElement>());
  const creatingOffersRef = useRef(new Set<string>());
  const attemptRef = useRef(0);
  const onLeaveRef = useRef(onLeave);
  onLeaveRef.current = onLeave;

  const removePeer = (socketId: string) => {
    const connection = connectionsRef.current.get(socketId);
    if (connection) {
      connection.onconnectionstatechange = null;
      connection.close();
    }
    connectionsRef.current.delete(socketId);
    sendersRef.current.delete(socketId);
    senderSetupRef.current.delete(socketId);
    peersRef.current.delete(socketId);
    pendingCandidatesRef.current.delete(socketId);
    creatingOffersRef.current.delete(socketId);
    const audio = audioElementsRef.current.get(socketId);
    if (audio) {
      audio.srcObject = null;
      audio.remove();
      audioElementsRef.current.delete(socketId);
    }
    setPeers((current) => current.filter((peer) => peer.socketId !== socketId));
    setRemoteVideos((current) => current.filter((video) => video.socketId !== socketId));
  };

  const closeConnections = () => {
    for (const socketId of Array.from(connectionsRef.current.keys())) removePeer(socketId);
    connectionsRef.current.clear();
    sendersRef.current.clear();
    peersRef.current.clear();
    setPeers([]);
    setRemoteVideos([]);
  };

  const replaceTrack = async (
    kind: "audio" | "camera" | "screen",
    track: MediaStreamTrack | null,
  ) => {
    await Promise.all(
      Array.from(sendersRef.current.values()).map((senders) =>
        senders[kind].replaceTrack(track),
      ),
    );
  };

  const stopCamera = async () => {
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraStreamRef.current = null;
    setCameraStream(null);
    await replaceTrack("camera", null);
  };

  const stopScreenShare = async () => {
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current = null;
    setScreenStream(null);
    await replaceTrack("screen", null);
  };

  const stopLocalStream = () => {
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraStreamRef.current = null;
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current = null;
    setCameraStream(null);
    setScreenStream(null);
    void replaceTrack("camera", null);
    void replaceTrack("screen", null);
    setMuted(false);
  };

  const leaveVoice = (notifyServer: boolean, clearRoom = false) => {
    attemptRef.current += 1;
    const socket = getSocket();
    if (notifyServer && socket.connected) socket.emit("voice:leave");
    closeConnections();
    stopLocalStream();
    setJoining(false);
    setJoined(false);
    if (clearRoom) onLeaveRef.current?.();
  };

  const addPeerConnection = (peer: VoicePeer): RTCPeerConnection => {
    const current = connectionsRef.current.get(peer.socketId);
    if (current) return current;

    const connection = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    connectionsRef.current.set(peer.socketId, connection);
    peersRef.current.set(peer.socketId, peer);
    const audio = connection.addTransceiver("audio", { direction: "sendrecv" }).sender;
    const camera = connection.addTransceiver("video", { direction: "sendrecv" }).sender;
    const screen = connection.addTransceiver("video", { direction: "sendrecv" }).sender;
    sendersRef.current.set(peer.socketId, { audio, camera, screen });
    const senderSetup = Promise.all([
      audio.replaceTrack(localStreamRef.current?.getAudioTracks()[0] || null),
      camera.replaceTrack(cameraStreamRef.current?.getVideoTracks()[0] || null),
      screen.replaceTrack(screenStreamRef.current?.getVideoTracks()[0] || null),
    ]).then(() => undefined).catch((cause: unknown) => {
      console.error("Could not attach voice media tracks", cause);
      setError("Could not attach your microphone or camera to the call.");
      throw cause;
    });
    senderSetupRef.current.set(peer.socketId, senderSetup);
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
    connection.ontrack = (event) => {
      const peerInfo = peersRef.current.get(peer.socketId);
      const stream = new MediaStream([event.track]);
      if (event.track.kind === "video") {
        const videoTransceivers = connection
          .getTransceivers()
          .filter((transceiver) => transceiver.receiver.track.kind === "video");
        const remoteVideoKind = videoTransceivers[0] === event.transceiver
          ? "camera"
          : "screen";
        setRemoteVideos((current) => [
          ...current.filter(
            (video) => video.socketId !== peer.socketId || video.kind !== remoteVideoKind,
          ),
          {
            socketId: peer.socketId,
            displayName: peerInfo?.displayName || peer.displayName,
            kind: remoteVideoKind,
            stream,
          },
        ]);
        event.track.addEventListener("ended", () => {
          setRemoteVideos((current) => current.filter((video) => video.stream !== stream));
        }, { once: true });
        return;
      }
      let audio = audioElementsRef.current.get(peer.socketId);
      if (!audio) {
        audio = new Audio();
        audio.autoplay = true;
        audioElementsRef.current.set(peer.socketId, audio);
      }
      audio.srcObject = stream;
      void audio.play().catch(() => {
        setAudioPlaybackBlocked(true);
      });
    };
    connection.oniceconnectionstatechange = () => {
      if (connection.iceConnectionState === "failed") {
        setError(
          `Could not connect to ${peer.displayName}. Configure a TURN relay for networks that block direct connections.`,
        );
      }
    };
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === "failed" || connection.connectionState === "closed") {
        removePeer(peer.socketId);
      }
    };
    return connection;
  };

  const connectToPeer = async (peer: VoicePeer, shouldOffer: boolean) => {
    peersRef.current.set(peer.socketId, peer);
    const connection = addPeerConnection(peer);
    await senderSetupRef.current.get(peer.socketId);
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
        await senderSetupRef.current.get(event.fromSocketId);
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
      setSocketConnected(false);
      leaveVoice(false);
      setError("Connection lost. Rejoin voice when you’re back online.");
    };
    const handleConnect = () => setSocketConnected(true);

    setSocketConnected(socket.connected);
    socket.on("connect", handleConnect);
    socket.on("voice:joined", handleJoined);
    socket.on("voice:peer-joined", handlePeerJoined);
    socket.on("voice:peer-left", handlePeerLeft);
    socket.on("voice:signal", handleSignal);
    socket.on("voice:error", handleVoiceError);
    socket.on("disconnect", handleDisconnect);
    return () => {
      socket.off("connect", handleConnect);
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

  useEffect(() => {
    if (autoJoin) void joinVoice();
  }, [autoJoin]);

  const toggleMute = () => {
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setMuted(!track.enabled);
  };

  const enableRemoteAudio = async () => {
    const results = await Promise.all(
      Array.from(audioElementsRef.current.values(), (audio) =>
        audio.play().then(() => true, () => false),
      ),
    );
    setAudioPlaybackBlocked(results.some((played) => !played));
  };

  const toggleCamera = async () => {
    if (cameraStreamRef.current) {
      try {
        await stopCamera();
      } catch (cause) {
        console.error("Could not turn off camera", cause);
        setError("Could not turn off your camera.");
      }
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera access is not available in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      cameraStreamRef.current = stream;
      setCameraStream(stream);
      await replaceTrack("camera", stream.getVideoTracks()[0] || null);
    } catch (cause) {
      console.error("Could not turn on camera", cause);
      setError(cause instanceof Error && cause.name === "NotAllowedError"
        ? "Allow camera access in your browser to turn on your camera."
        : "Could not access your camera.");
    }
  };

  const toggleScreenShare = async () => {
    if (screenStreamRef.current) {
      try {
        await stopScreenShare();
      } catch (cause) {
        console.error("Could not stop screen sharing", cause);
        setError("Could not stop screen sharing.");
      }
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError("Screen sharing is not available in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const track = stream.getVideoTracks()[0];
      if (!track) {
        stream.getTracks().forEach((item) => item.stop());
        setError("No screen or window was selected.");
        return;
      }
      screenStreamRef.current = stream;
      setScreenStream(stream);
      track.addEventListener("ended", () => {
        if (screenStreamRef.current === stream) void stopScreenShare();
      }, { once: true });
      await replaceTrack("screen", track);
    } catch (cause) {
      if (cause instanceof Error && cause.name === "NotAllowedError") return;
      console.error("Could not start screen sharing", cause);
      setError("Could not start screen sharing.");
    }
  };

  return (
    <div className="fixed bottom-4 right-4 z-50 flex max-h-[75vh] w-[min(26rem,calc(100vw-2rem))] flex-col gap-3 overflow-y-auto rounded-xl border border-border bg-background/95 p-3 shadow-xl backdrop-blur">
      {remoteVideos.length > 0 && (
        <div className="grid gap-2">
          {remoteVideos.map((video) => (
            <div key={`${video.socketId}:${video.kind}`} className="space-y-1">
              <p className="text-xs text-muted-foreground">
                {video.displayName} · {video.kind === "screen" ? "Screen" : "Camera"}
              </p>
              <VideoPreview stream={video.stream} label={`${video.displayName} ${video.kind}`} />
            </div>
          ))}
        </div>
      )}
      {screenStream && (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">Your screen share</p>
          <VideoPreview stream={screenStream} label="Your screen share preview" />
        </div>
      )}
      {cameraStream && !screenStream && (
        <VideoPreview stream={cameraStream} label="Your camera preview" />
      )}
      <div className="flex items-center gap-1.5">
      <span className="min-w-0 flex-1 truncate text-sm font-medium">
        {joined ? `In voice · ${roomLabel}` : `Voice · ${roomLabel}`}
      </span>
      {joined ? (
        <>
          {audioPlaybackBlocked && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void enableRemoteAudio()}
            >
              <Volume2 className="mr-1 h-4 w-4" />
              Enable audio
            </Button>
          )}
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
            variant={cameraStream ? "secondary" : "ghost"}
            size="icon"
            onClick={() => void toggleCamera()}
            aria-label={cameraStream ? "Turn camera off" : "Turn camera on"}
            title={cameraStream ? "Turn camera off" : "Turn camera on"}
          >
            {cameraStream ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
          </Button>
          <Button
            type="button"
            variant={screenStream ? "secondary" : "ghost"}
            size="icon"
            onClick={() => void toggleScreenShare()}
            aria-label={screenStream ? "Stop screen sharing" : "Share your screen"}
            title={screenStream ? "Stop screen sharing" : "Share your screen"}
          >
            <MonitorUp className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="icon"
            onClick={() => leaveVoice(true, true)}
            aria-label="Leave voice chat"
            title="Leave voice chat"
          >
            <PhoneOff className="h-4 w-4" />
          </Button>
        </>
      ) : joining ? (
        <span className="text-xs text-muted-foreground">Joining...</span>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!socketConnected}
          onClick={() => void joinVoice()}
        >
          Retry voice
        </Button>
      )}
      {joined && (
        <span
          className="max-w-20 truncate text-[10px] text-muted-foreground sm:max-w-36 sm:text-xs"
          title={["You", ...peers.map((peer) => peer.displayName)].join(", ")}
          aria-label={`You and ${peers.length} other ${peers.length === 1 ? "person" : "people"} in voice`}
        >
          <Users className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
        {peers.length ? `${peers.length + 1} in voice` : "Waiting for others"}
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
    </div>
  );
}
