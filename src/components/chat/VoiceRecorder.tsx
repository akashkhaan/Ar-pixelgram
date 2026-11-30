import React, {useEffect,useRef,useState} from 'react';
import {Trash2,Send,Pause,Mic,Loader2} from 'lucide-react';
import {toast} from 'sonner';
import {Button} from '@/components/ui/button';
import {formatVoiceTime,VOICE_LIMIT_SECONDS} from './chatAudio';
import './chat-design.css';
interface VoiceRecorderProps {onSendAudio:(blob:Blob,durationSecs:number)=>Promise<void>|void;onCancel:()=>void;isSending?:boolean}
export const VoiceRecorder:React.FC<VoiceRecorderProps>=({onSendAudio,onCancel,isSending=false})=>{
  const [paused,setPaused]=useState(false),[duration,setDuration]=useState(0),[ready,setReady]=useState(false),[finishing,setFinishing]=useState(false);
  const recorderRef=useRef<MediaRecorder|null>(null),streamRef=useRef<MediaStream|null>(null),contextRef=useRef<AudioContext|null>(null),canvasRef=useRef<HTMLCanvasElement|null>(null);
  const secondsRef=useRef(0),chunksRef=useRef<Blob[]>([]),sendRef=useRef(onSendAudio),cancelRef=useRef(onCancel),submitRef=useRef<()=>void>(()=>{}),busyRef=useRef(false);
  sendRef.current=onSendAudio;cancelRef.current=onCancel;
  useEffect(()=>{
    let cancelled=false,frame=0,clock=0,lastTick=0;
    const cleanup=()=>{cancelAnimationFrame(frame);window.clearInterval(clock);streamRef.current?.getTracks().forEach(t=>t.stop());void contextRef.current?.close().catch(()=>{});};
    const start=async()=>{
      try{
        if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined')throw new Error('unsupported');
        const stream=await navigator.mediaDevices.getUserMedia({audio:true});if(cancelled){stream.getTracks().forEach(t=>t.stop());return;}
        streamRef.current=stream;
        const mime=['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg'].find(type=>MediaRecorder.isTypeSupported(type));
        const recorder=new MediaRecorder(stream,mime?{mimeType:mime}:undefined);recorderRef.current=recorder;
        recorder.ondataavailable=e=>{if(e.data.size)chunksRef.current.push(e.data);};
        recorder.start(100);setReady(true);lastTick=performance.now();
        clock=window.setInterval(()=>{const now=performance.now();if(recorder.state==='recording'){secondsRef.current+=(now-lastTick)/1000;setDuration(secondsRef.current);}lastTick=now;if(secondsRef.current>=VOICE_LIMIT_SECONDS&&!busyRef.current)submitRef.current();},100);
        let analyser:AnalyserNode|null=null;
        try{const context=new AudioContext();contextRef.current=context;analyser=context.createAnalyser();analyser.fftSize=256;context.createMediaStreamSource(stream).connect(analyser);await context.resume();}catch{/* Recording remains usable if visual analysis is unavailable. */}
        const data=new Uint8Array(256),history:number[]=[];
        const draw=()=>{
          if(cancelled)return;
          const canvas=canvasRef.current,ctx=canvas?.getContext('2d');
          if(canvas&&ctx){const width=canvas.clientWidth,height=canvas.clientHeight,dpr=window.devicePixelRatio||1;
            if(canvas.width!==Math.round(width*dpr)||canvas.height!==Math.round(height*dpr)){canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);}
            ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);
            if(analyser&&recorder.state==='recording'){analyser.getByteTimeDomainData(data);const rms=Math.sqrt(data.reduce((n,b)=>n+((b-128)/128)**2,0)/data.length);history.push(Math.min(1,rms*4.5));if(history.length>100)history.shift();}
            const css=getComputedStyle(canvas),gradient=ctx.createLinearGradient(0,0,Math.max(1,width),0);gradient.addColorStop(0,css.getPropertyValue('--pg-violet').trim());gradient.addColorStop(1,css.getPropertyValue('--pg-pink').trim());ctx.strokeStyle=gradient;ctx.lineWidth=3;ctx.lineCap='round';ctx.globalAlpha=recorder.state==='paused'?.45:1;ctx.beginPath();
            history.forEach((v,i)=>{const x=width-5-(history.length-1-i)*5;if(x<0)return;const h=Math.max(4,v*(height-6));ctx.moveTo(x,height/2-h/2);ctx.lineTo(x,height/2+h/2);});ctx.stroke();}
          frame=requestAnimationFrame(draw);
        };frame=requestAnimationFrame(draw);
      }catch(err){cleanup();if(!cancelled){toast.error('Microphone permission required for voice notes.');cancelRef.current();}}
    };void start();
    return()=>{cancelled=true;const recorder=recorderRef.current;if(recorder&&recorder.state!=='inactive'){recorder.ondataavailable=null;recorder.onstop=null;recorder.stop();}cleanup();};
  },[]);
  const submit=async()=>{
    const recorder=recorderRef.current;if(!recorder||busyRef.current||isSending)return;busyRef.current=true;setFinishing(true);
    try{const blob=await new Promise<Blob>(resolve=>{const complete=()=>resolve(new Blob(chunksRef.current,{type:recorder.mimeType||'audio/webm'}));if(recorder.state==='inactive')complete();else{recorder.onstop=complete;recorder.stop();}});
      streamRef.current?.getTracks().forEach(t=>t.stop());if(!blob.size)throw new Error('Empty recording');
      await sendRef.current(blob,Math.max(1,Math.round(secondsRef.current)));
    }catch(err){toast.error('Voice message failed. Try sending again.');}finally{busyRef.current=false;setFinishing(false);}
  };submitRef.current=()=>{void submit();};
  const toggle=()=>{const recorder=recorderRef.current;if(!recorder||recorder.state==='inactive')return;if(recorder.state==='recording'){recorder.pause();setPaused(true);}else{recorder.resume();setPaused(false);}};
  return <div className={`pg-chat-system pg-record ${paused?'paused':''}`}>
    <Button type="button" variant="ghost" size="icon" className="pg-record-tool trash" aria-label="Delete recording" disabled={isSending||finishing} onClick={()=>cancelRef.current()}><Trash2 size={18}/></Button>
    <i className="pg-record-dot"/><span className="pg-record-time">{formatVoiceTime(duration)}</span><canvas ref={canvasRef} aria-label="Live voice waveform"/>
    <Button type="button" variant="ghost" size="icon" className="pg-record-tool" aria-label={paused?'Resume recording':'Pause recording'} disabled={!ready||isSending||finishing} onClick={toggle}>{paused?<Mic size={18}/>:<Pause size={18}/>}</Button>
    <Button type="button" variant="ghost" size="icon" className="pg-record-send" aria-label="Send voice message" disabled={!ready||isSending||finishing} onClick={()=>void submit()}><svg className="pg-record-ring" viewBox="0 0 44 44"><circle cx="22" cy="22" r="20.5" strokeDasharray="128.8" strokeDashoffset={128.8*(1-Math.min(1,duration/VOICE_LIMIT_SECONDS))}/></svg>{isSending||finishing?<Loader2 size={18} className="animate-spin"/>:<Send size={18}/>}</Button>
  </div>;
};
