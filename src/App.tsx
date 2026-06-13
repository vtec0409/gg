import React, { useState, useRef, useEffect } from 'react';
import { Play, Loader2, Activity, AlertCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import Markdown from 'react-markdown';

interface Job {
  id: string;
  status: 'pending' | 'downloading' | 'processing_stems' | 'analyzing_audio' | 'completed' | 'error';
  message: string;
  stems: Record<string, string> | null;
  analysis: string | null;
  error?: string;
}

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [activeTab, setActiveTab] = useState<'url' | 'file'>('url');
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!event.origin.endsWith('.run.app') && !event.origin.includes('localhost')) {
        return;
      }
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        setIsAuthenticated(true);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const handleSignIn = async () => {
    try {
      const redirectUri = `${window.location.origin}/auth/callback`;
      const response = await fetch(`/api/auth/url?redirectUri=${encodeURIComponent(redirectUri)}`);
      const data = await response.json();
      
      if (!response.ok) {
        throw new Error(data.error || 'Failed to get auth URL');
      }

      const authWindow = window.open(data.url, 'oauth_popup', 'width=600,height=700');
      if (!authWindow) {
        alert('Please allow popups for this site to connect your account.');
      }
    } catch (error: any) {
      console.error('OAuth error:', error);
      alert(error.message);
    }
  };

  // Poll job status
  useEffect(() => {
    if (!jobId) return;

    let timeoutId: number;
    let isActive = true;

    const poll = async () => {
      try {
        const res = await fetch(`/api/jobs/${jobId}`);
        if (!res.ok) throw new Error('Job endpoint failed');
        const data = await res.json();
        
        if (isActive) {
          setJob(data);
          if (data.status !== 'completed' && data.status !== 'error') {
             timeoutId = window.setTimeout(poll, 2000);
          }
        }
      } catch (err) {
        console.error("Polling error:", err);
        if (isActive) timeoutId = window.setTimeout(poll, 3000);
      }
    };

    poll();
    return () => {
      isActive = false;
      window.clearTimeout(timeoutId);
    };
  }, [jobId]);

  const handleUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;
    
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/jobs/youtube', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to start job');
      setJobId(data.id);
    } catch (err: any) {
      alert("Error: " + err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;

    setIsSubmitting(true);
    const formData = new FormData();
    formData.append('audio', file);

    try {
      const res = await fetch('/api/jobs/upload', {
        method: 'POST',
        body: formData
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to start job');
      setJobId(data.id);
    } catch (err: any) {
      alert("Error: " + err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const reset = () => {
    setJobId(null);
    setJob(null);
    setUrl('');
    setFile(null);
  };

  return (
    <div className="min-h-screen bg-[#050608] text-zinc-300 flex flex-col font-sans relative">
      {/* Ambient Glows */}
      <div className="fixed top-[-10%] left-[-10%] w-[40%] h-[40%] bg-blue-600/10 rounded-full blur-[120px] pointer-events-none z-0"></div>
      <div className="fixed bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-indigo-600/10 rounded-full blur-[120px] pointer-events-none z-0"></div>

      <header className="flex items-center justify-between px-6 lg:px-10 py-6 border-b border-white/5 z-10 sticky top-0 bg-[#050608]/80 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-gradient-to-tr from-blue-500 to-indigo-600 rounded-lg flex items-center justify-center shadow-lg shadow-blue-500/20">
            <div className="w-4 h-4 border-2 border-white rounded-full"></div>
          </div>
          <span className="text-xl font-bold tracking-tight text-white">SONIC.ATOM <span className="text-xs font-mono font-normal opacity-50 ml-2 uppercase tracking-widest hidden sm:inline">v4.0 Pro</span></span>
        </div>
        <div className="flex gap-6 items-center">
          <div className="text-right hidden sm:block">
            <div className="text-[10px] uppercase tracking-widest text-zinc-500">Neural Engine</div>
            <div className={`text-xs font-mono ${isAuthenticated ? 'text-blue-400' : 'text-red-400'}`}>
               {isAuthenticated ? 'ACTIVE: 4.8 TFLOPS' : 'LOCKED: USER AUTH REQUIRED'}
            </div>
          </div>
          <div className="w-10 h-10 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center cursor-pointer hover:bg-zinc-700 transition-colors" onClick={reset} title="New Session">
            <div className={`w-2 h-2 rounded-full ${isAuthenticated ? 'bg-green-500' : 'bg-red-500'}`}></div>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-12 flex flex-col z-10 relative">
        <AnimatePresence mode="wait">
          {!isAuthenticated && (
            <motion.div
              key="auth"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="w-full max-w-md mx-auto mt-24"
            >
              <div className="bg-zinc-900/40 border border-white/5 rounded-3xl p-10 text-center shadow-2xl backdrop-blur-sm flex flex-col items-center">
                <div className="w-16 h-16 rounded-full border border-blue-500/30 flex items-center justify-center mb-6 bg-blue-500/10">
                   <div className="w-6 h-6 border-b-2 border-blue-500 rounded-full"></div>
                </div>
                <h3 className="text-xl font-bold tracking-tight text-white mb-2">Restricted Area</h3>
                <p className="text-zinc-500 text-sm mb-8 leading-relaxed">
                  Authentication is required to access the Neural Deconstruction compute node.
                </p>
                <button 
                  onClick={handleSignIn}
                  className="w-full bg-white text-black py-4 rounded-xl font-bold uppercase tracking-widest text-xs hover:bg-zinc-200 transition-colors flex items-center justify-center gap-3"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24">
                      <path fill="currentColor" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                      <path fill="currentColor" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="currentColor" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                      <path fill="currentColor" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                  </svg>
                  Sign in with Google
                </button>
                <div className="mt-6 text-[10px] text-zinc-600 font-mono text-center uppercase tracking-widest">
                  OAuth Authorization Flow
                </div>
              </div>
            </motion.div>
          )}

          {isAuthenticated && !jobId && (
            <motion.div 
              key="input"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="w-full max-w-2xl mx-auto mt-16"
            >
              <div className="text-center mb-10">
                <h2 className="text-3xl font-bold tracking-tight text-white mb-3">Extract & Isolate Audio</h2>
                <p className="text-zinc-500 leading-relaxed max-w-md mx-auto text-sm">
                  Split music and object recordings into precise acoustic stems and generate an AI-powered chronological timeline of all instruments and voices.
                </p>
              </div>

              <div className="bg-zinc-900/40 border border-white/5 rounded-3xl p-8 relative flex flex-col justify-center items-center shadow-2xl backdrop-blur-sm">
                <div className="flex p-1 gap-1 bg-black/40 rounded-xl mb-6 w-full">
                  <button onClick={() => setActiveTab('url')} className={`flex-1 py-3 text-[10px] font-bold uppercase tracking-widest rounded-lg transition-all ${activeTab === 'url' ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20' : 'text-zinc-500 hover:text-zinc-300'}`}>YouTube Link</button>
                  <button onClick={() => setActiveTab('file')} className={`flex-1 py-3 text-[10px] font-bold uppercase tracking-widest rounded-lg transition-all ${activeTab === 'file' ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20' : 'text-zinc-500 hover:text-zinc-300'}`}>Audio Upload</button>
                </div>
                
                <div className="w-full">
                  {activeTab === 'url' ? (
                    <form onSubmit={handleUrlSubmit} className="relative flex items-center w-full">
                      <input 
                        type="url" 
                        placeholder="Paste YouTube URL to decompose..." 
                        value={url}
                        onChange={e => setUrl(e.target.value)}
                        disabled={isSubmitting}
                        required
                        className="w-full bg-zinc-900/80 border border-zinc-700/50 rounded-full py-4 pl-6 pr-36 text-sm focus:outline-none focus:border-blue-500/50 transition-all text-zinc-200 shadow-inner"
                      />
                      <button 
                        type="submit" 
                        disabled={isSubmitting || !url}
                        className="absolute right-2 bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-bold uppercase tracking-widest px-6 py-2.5 rounded-full transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                      >
                        {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Decompose'}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleFileSubmit} className="relative flex items-center w-full">
                      <input
                        type="file"
                        accept="audio/*,video/mp4"
                        onChange={e => setFile(e.target.files?.[0] || null)}
                        disabled={isSubmitting}
                        required
                        className="w-full bg-zinc-900/80 border border-zinc-700/50 rounded-full py-2.5 pl-4 pr-36 text-sm focus:outline-none focus:border-blue-500/50 transition-all text-zinc-200 shadow-inner file:mr-4 file:py-1.5 file:px-4 file:rounded-full file:border-0 file:text-[10px] file:uppercase file:tracking-widest file:font-bold file:bg-zinc-800 file:text-zinc-300 hover:file:bg-zinc-700 cursor-pointer"
                      />
                      <button 
                        type="submit" 
                        disabled={isSubmitting || !file}
                        className="absolute right-2 bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-bold uppercase tracking-widest px-6 py-2.5 rounded-full transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                      >
                        {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Decompose'}
                      </button>
                    </form>
                  )}
                </div>
              </div>
            </motion.div>
          )}

          {jobId && job && (job.status !== 'completed' && job.status !== 'error') && (
            <motion.div
              key="processing"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="flex-1 flex flex-col items-center justify-center max-w-xl mx-auto w-full"
            >
              <div className="bg-zinc-900/40 border border-white/5 rounded-3xl p-10 relative flex flex-col justify-center items-center shadow-2xl backdrop-blur-sm w-full">
                {/* Spectral Sphere Replica */}
                <div className="relative w-56 h-56 flex items-center justify-center mb-10">
                  <div className="absolute inset-0 border border-blue-500/20 rounded-full animate-[pulse_3s_ease-in-out_infinite]"></div>
                  <div className="absolute inset-4 border border-indigo-500/10 rounded-full"></div>
                  <div className="absolute inset-12 border border-blue-500/30 rounded-full flex items-center justify-center">
                     <Activity className="w-8 h-8 text-blue-400 animate-pulse" />
                  </div>
                  {/* Spectral Lines */}
                  <div className="absolute w-full h-[1px] bg-gradient-to-r from-transparent via-blue-500 to-transparent rotate-45 opacity-40"></div>
                  <div className="absolute w-full h-[1px] bg-gradient-to-r from-transparent via-indigo-500 to-transparent -rotate-45 opacity-40"></div>
                </div>
                
                <h3 className="text-[10px] uppercase tracking-[0.2em] mb-4 text-blue-400 font-bold">Processing Protocol</h3>
                <p className="text-zinc-400 text-center text-xs font-mono mb-10 h-8">{job.message}</p>
                <div className="w-full grid grid-cols-3 gap-2">
                   <StatusPill active={job.status === 'downloading' || job.status === 'processing_stems' || job.status === 'analyzing_audio'} label="Ingest" />
                   <StatusPill active={job.status === 'processing_stems' || job.status === 'analyzing_audio'} label="Demucs" />
                   <StatusPill active={job.status === 'analyzing_audio'} label="Gemini AI" />
                </div>
              </div>
            </motion.div>
          )}

          {jobId && job?.status === 'error' && (
            <motion.div
               key="error"
               initial={{ opacity: 0 }} animate={{ opacity: 1 }}
               className="w-full max-w-lg mx-auto mt-20"
            >
               <div className="bg-red-500/10 border border-red-500/20 rounded-3xl p-8 text-center flex flex-col items-center">
                  <AlertCircle className="w-12 h-12 text-red-500 mb-6" />
                  <h3 className="text-[10px] uppercase tracking-[0.2em] font-bold text-red-400 mb-4">Workflow Terminated</h3>
                  <p className="text-red-300/80 text-sm mb-8 font-mono">{job.error}</p>
                  <button onClick={reset} className="px-6 py-2 bg-red-500/20 text-red-400 text-[10px] tracking-widest uppercase font-bold rounded-full hover:bg-red-500/30 transition-colors">
                    Acknowledge & Retry
                  </button>
               </div>
            </motion.div>
          )}

          {jobId && job?.status === 'completed' && (
            <motion.div
               key="results"
               initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
               className="w-full flex flex-col lg:flex-row gap-10"
            >
                {/* Spectral Deconstructor Area (Logs) */}
                <div className="flex-1 flex flex-col gap-6">
                  <div className="flex-1 bg-zinc-900/40 border border-white/5 rounded-3xl p-8 relative shadow-2xl backdrop-blur-sm">
                     <div className="flex items-center gap-3 mb-8 pb-4 border-b border-white/5">
                        <Activity className="w-5 h-5 text-blue-400" />
                        <h2 className="text-xs font-bold uppercase tracking-[0.2em] text-white">Audio Intelligence Timeline</h2>
                     </div>
                     <div className="prose prose-invert max-w-none text-sm markdown-body tracking-wide text-zinc-300 font-sans">
                         {job.analysis ? (
                             <Markdown>{job.analysis}</Markdown>
                         ) : (
                             <div className="p-4 bg-black/40 rounded-xl text-zinc-500 text-center uppercase tracking-widest text-[10px]">Timeline generation escaped.</div>
                         )}
                     </div>
                  </div>
                </div>

                {/* Stems Sidebar */}
                <div className="w-full lg:w-96 flex flex-col gap-4">
                  <h3 className="text-[10px] font-bold uppercase tracking-[0.2em] text-zinc-500 px-2 mt-2">Isolated Stems</h3>
                  
                  <div className="flex-1 flex flex-col gap-3">
                     {job.stems ? (
                        Object.entries(job.stems as Record<string, string>).map(([name, uri], idx) => {
                          const colors = ["bg-blue-500", "bg-indigo-400", "bg-cyan-400", "bg-orange-400", "bg-amber-400", "bg-rose-400"];
                          return <AudioPlayer key={name} name={name} url={uri} colorClass={colors[idx % colors.length]} />
                        })
                     ) : (
                        <div className="p-4 border border-white/5 bg-zinc-900/80 rounded-xl text-[10px] text-zinc-500 text-center uppercase tracking-widest">
                          Audio stem isolation could not be completed.
                        </div>
                     )}
                  </div>
                  
                  <div className="mt-4 p-5 bg-zinc-900/80 border border-white/5 rounded-xl opacity-60">
                    <div className="flex justify-between items-center mb-4">
                      <span className="text-[10px] font-bold text-white uppercase tracking-widest">Object Separation</span>
                      <span className="text-[10px] text-zinc-500 italic">Analyzed</span>
                    </div>
                    <div className="h-10 bg-zinc-800/80 rounded-lg flex items-center justify-center text-[10px] tracking-[0.15em] text-blue-400 font-mono">
                       REFER TO TIMELINE LOG
                    </div>
                  </div>
                </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <footer className="px-6 lg:px-10 py-6 border-t border-white/5 flex flex-col sm:flex-row items-center justify-between text-[10px] uppercase tracking-widest text-zinc-500 font-mono mt-auto z-10 bg-[#050608]/80 backdrop-blur-md">
        <div className="flex gap-8 mb-4 sm:mb-0">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 bg-blue-500 rounded-full"></span>
            Neural Split Engine: Stable
          </div>
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 bg-green-500 rounded-full"></span>
            Buffer: 1024 Samples
          </div>
        </div>
        <div>© 2026 DECONSTRUCT AI LABS</div>
      </footer>
    </div>
  );
}

function StatusPill({ active, label }: { active: boolean, label: string }) {
  return (
    <div className={`h-1 rounded-full w-full transition-colors duration-500 ${active ? 'bg-blue-500 shadow-[0_0_10px_rgba(59,130,246,0.6)]' : 'bg-zinc-800'}`}>
       <div className="text-center mt-2 text-[9px] uppercase tracking-[0.2em] font-mono text-zinc-500">{label}</div>
    </div>
  );
}

function AudioPlayer({ name, url, colorClass }: { name: string, url: string, colorClass: string }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);

  const togglePlay = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
    } else {
      audioRef.current.play();
    }
    setIsPlaying(!isPlaying);
  };

  const onTimeUpdate = () => {
    if (!audioRef.current) return;
    const p = (audioRef.current.currentTime / audioRef.current.duration) * 100;
    setProgress(p || 0);
  };

  return (
    <div className="bg-zinc-900/80 p-5 rounded-2xl border border-white/5 flex flex-col gap-4">
      <div className="flex justify-between items-center px-1">
        <span className="text-[11px] font-bold text-white uppercase tracking-widest">{name}</span>
        <a href={url} download target="_blank" rel="noreferrer" className="text-[9px] font-bold text-blue-500 hover:text-blue-400 uppercase tracking-widest transition-colors">Download</a>
      </div>
      <div className="flex items-center gap-3 bg-black/40 p-2.5 rounded-xl">
        <div className={`w-1 ${colorClass} h-8 rounded-full ml-1`}></div>
        <button 
          onClick={togglePlay}
          className="w-8 h-8 flex-shrink-0 bg-transparent text-white flex items-center justify-center hover:text-blue-400 transition-colors ml-1"
        >
           {isPlaying ? <span className="w-2.5 h-2.5 bg-blue-500 rounded-sm"></span> : <Play className="w-4 h-4 fill-current ml-0.5" />}
        </button>
        <div className="flex-1 h-1.5 bg-zinc-900 rounded-full overflow-hidden cursor-pointer relative ml-2 mr-3" onClick={(e) => {
           if(!audioRef.current) return;
           const rect = e.currentTarget.getBoundingClientRect();
           const percent = (e.clientX - rect.left) / rect.width;
           audioRef.current.currentTime = percent * audioRef.current.duration;
        }}>
           <div className={`absolute top-0 left-0 bottom-0 ${colorClass} opacity-80 transition-all duration-75`} style={{ width: `${progress}%` }}></div>
        </div>
      </div>

      <audio 
        ref={audioRef} 
        src={url} 
        onTimeUpdate={onTimeUpdate}
        onEnded={() => setIsPlaying(false)}
        className="hidden"
      />
    </div>
  );
}

