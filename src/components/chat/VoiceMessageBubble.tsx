import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { clampVoiceSeek, formatVoiceTime, nextVoiceSpeed, voiceSeconds } from './chatAudio';
import './chat-design.css';
interface VoiceMessageBubbleProps { audioUrl: string; durationText?: string; isMe: boolean; className?: string }
export const VoiceMessageBubble: React.FC<VoiceMessageBubbleProps> = ({audioUrl,durationText,isMe,className}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pendingSeek = useRef<number | null>(null);
  const [isPlaying,setIsPlaying] = useState(false);
  const [currentTime,setCurrentTime] = useState(0);
  const [duration,setDuration] = useState(voiceSeconds(durationText));
  const [speed,setSpeed] = useState(1);
  useEffect(() => {
    const audio = new Audio(audioUrl); audio.preload = 'metadata'; audioRef.current = audio;
    setCurrentTime(0);setIsPlaying(false);setSpeed(1);setDuration(voiceSeconds(durationText));
    const metadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) setDuration(audio.duration);
      if (pendingSeek.current !== null && audio.readyState >= 1) {audio.currentTime = pendingSeek.current;pendingSeek.current = null;}
    };
    const time = () => setCurrentTime(audio.currentTime);
    const playing = () => setIsPlaying(true), paused = () => setIsPlaying(false);
    const ended = () => {setIsPlaying(false);setCurrentTime(0);audio.currentTime=0;};
    const stopOther = (event: Event) => {if ((event as CustomEvent).detail !== audio) audio.pause();};
    audio.addEventListener('loadedmetadata',metadata);audio.addEventListener('durationchange',metadata);
    audio.addEventListener('timeupdate',time);audio.addEventListener('play',playing);audio.addEventListener('pause',paused);audio.addEventListener('ended',ended);
    window.addEventListener('pg-voice-playing',stopOther);
    return () => {audio.pause();audio.src='';audioRef.current=null;pendingSeek.current=null;window.removeEventListener('pg-voice-playing',stopOther);};
  },[audioUrl,durationText]);
  const togglePlay = async (e:React.MouseEvent) => {
    e.stopPropagation();const audio=audioRef.current;if(!audio)return;
    if(!audio.paused){audio.pause();return;}
    window.dispatchEvent(new CustomEvent('pg-voice-playing',{detail:audio}));
    try {await audio.play();}catch(err){setIsPlaying(false);console.error('Audio play failed:',err);}
  };
  const seek = (value:number) => {const audio=audioRef.current;if(!audio)return;const time=clampVoiceSeek(value,duration);setCurrentTime(time);if(audio.readyState>=1)audio.currentTime=time;else pendingSeek.current=time;};
  const heights=[25,45,75,55,90,65,40,85,100,70,50,80,95,60,45,70,40,30,65,90,40,70,55,85,40,75,50,90,65,30];
  return <div className={cn('pg-chat-system pg-voice-bubble',isMe?'sent':'received',isPlaying&&'playing',className)}>
    <Button type="button" variant="ghost" size="icon" className="pg-voice-play" onClick={togglePlay} aria-label={isPlaying?'Pause voice message':'Play voice message'}>{isPlaying?<Pause size={18} fill="currentColor"/>:<Play size={18} fill="currentColor"/>}</Button>
    <div className="pg-waveform">{heights.map((h,i)=><i key={i} className={duration>0&&i/heights.length<currentTime/duration?'on':''} style={{'--bar-height':`${h}%`,'--bar-delay':`${i*35}ms`} as React.CSSProperties}/>)}
      <input type="range" aria-label="Seek voice message" min={0} max={duration||1} step={0.05} value={Math.min(currentTime,duration||1)} disabled={!duration} onClick={e=>e.stopPropagation()} onChange={e=>seek(Number(e.target.value))}/>
    </div>
    <div className="pg-voice-right"><span>{formatVoiceTime(currentTime>0||isPlaying?Math.max(0,duration-currentTime):duration)}</span><Button type="button" variant="ghost" className="pg-voice-speed" aria-label="Playback speed" onClick={e=>{e.stopPropagation();const next=nextVoiceSpeed(speed);setSpeed(next);if(audioRef.current)audioRef.current.playbackRate=next;}}>{speed}x</Button></div>
  </div>;
};
