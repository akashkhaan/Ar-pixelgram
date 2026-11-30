import React from 'react';
import { Button } from '@/components/ui/button';
import './chat-design.css';
import { Phone, PhoneMissed, Video, PhoneCall } from 'lucide-react';

interface CallMessageCardProps {
  content: string;
  timestamp: string;
  isMe?: boolean;
  onCallBack?: (kind: 'audio' | 'video') => void;
  isGroup?: boolean;
}

export function isCallEventMessage(content?: string | null): boolean {
  if (!content || typeof content !== 'string') return false;
  const c = content.trim();
  return (
    c.startsWith('📞') ||
    c.startsWith('🎥') ||
    c.startsWith('📵') ||
    c.includes('call ended') ||
    c.includes('Call ended') ||
    c.includes('Missed call') ||
    c.includes('missed call') ||
    c.includes('Voice call') ||
    c.includes('Audio call') ||
    c.includes('Video call') ||
    c.includes('Group audio call') ||
    c.includes('Group video call') ||
    c.includes('Declined call')
  );
}

export const CallMessageCard: React.FC<CallMessageCardProps> = ({
  content,
  timestamp,
  isMe,
  onCallBack,
  isGroup = false,
}) => {
  const isVideo = content.toLowerCase().includes('video') || content.includes('🎥');
  const isMissed =
    content.toLowerCase().includes('missed') ||
    content.includes('📵') ||
    content.toLowerCase().includes('declined') ||
    content.toLowerCase().includes('no-answer');
  const isDeclined = content.toLowerCase().includes('declined');
  const isGroupCall = isGroup || content.toLowerCase().includes('group');

  // Extract duration if present: e.g. "· 02:15"
  let duration = '';
  if (content.includes('·')) {
    const parts = content.split('·');
    duration = parts[1]?.trim() || '';
  }

  // Determine Title & Subtitle
  let title = '';
  if (isGroupCall) {
    title = isVideo ? 'Group Video Call' : 'Group Audio Call';
  } else if (isMissed) {
    title = isDeclined
      ? isVideo ? 'Declined Video Call' : 'Declined Audio Call'
      : isVideo ? 'Missed Video Call' : 'Missed Audio Call';
  } else {
    title = isVideo ? 'Video Call' : 'Audio Call';
  }

  let subtitle = '';
  if (duration) {
    subtitle = `Ended · ${duration}`;
  } else if (isMissed) {
    subtitle = isDeclined ? 'Call declined' : 'Missed call';
  } else {
    subtitle = 'Call ended';
  }

  const timeFormatted = (() => {
    try {
      const d = new Date(timestamp);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  })();

  return (
    <div className={`pg-chat-system pg-call-row ${isMe ? 'me' : ''}`}>
      <div className={`pg-call-card ${isMissed ? 'missed' : ''}`}>
        <span className="pg-call-icon">{isMissed ? <PhoneMissed size={20}/> : isVideo ? <Video size={20}/> : <PhoneCall size={20}/>}</span>
        <div className="pg-call-copy"><b>{title}</b><small>{subtitle}{timeFormatted ? ` · ${timeFormatted}` : ''}</small></div>
        {onCallBack && <Button type="button" variant="ghost" className="pg-call-back" onClick={() => onCallBack(isVideo ? 'video' : 'audio')}>
          {isVideo ? <Video size={14}/> : <Phone size={14}/>}<span>{isGroupCall ? 'Call' : 'Call back'}</span>
        </Button>}
      </div>
    </div>
  );
};
