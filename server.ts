import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import fs from 'fs';
import os from 'os';
import youtubedl from 'youtube-dl-exec';
import Replicate from 'replicate';
import { GoogleGenAI } from '@google/genai';

const app = express();
const PORT = Number(process.env.PORT) || 3000;
app.use(express.json());

// Set up temporary storage for file uploads
const upload = multer({ dest: os.tmpdir() });

interface Job {
  id: string;
  status: 'pending' | 'downloading' | 'processing_stems' | 'analyzing_audio' | 'completed' | 'error';
  message: string;
  stems: any | null;
  analysis: string | null;
  error?: string;
}

const jobs = new Map<string, Job>();

const parseKeys = (envVar?: string) => (envVar || "").split(',').map(k => k.trim()).filter(k => k);

app.get('/api/auth/url', (req, res) => {
  const redirectUri = req.query.redirectUri as string;
  const clientId = process.env.GOOGLE_CLIENT_ID;
  
  if (!clientId) {
    return res.status(500).json({ error: 'GOOGLE_CLIENT_ID is not configured in environment variables.' });
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email',
  });
  
  res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params}` });
});

app.get(['/auth/callback', '/auth/callback/'], (req, res) => {
  res.send(`
    <html>
      <body>
        <script>
          if (window.opener) {
            window.opener.postMessage({ type: 'OAUTH_AUTH_SUCCESS', code: '${req.query.code}' }, '*');
            window.close();
          } else {
            window.location.href = '/';
          }
        </script>
        <p style="font-family: sans-serif; padding: 20px;">Authentication successful. This window should close automatically.</p>
      </body>
    </html>
  `);
});

let replicateIndex = 0;
async function executeWithReplicateChain<T>(action: (key: string) => Promise<T>): Promise<T> {
  const keys = parseKeys(process.env.REPLICATE_API_TOKEN);
  if (keys.length === 0) throw new Error("REPLICATE_API_TOKEN is missing. Please add it to your environment variables (Settings -> Secrets) to perform audio separation. You can provide multiple comma-separated keys for rotation.");

  let lastError = null;
  let startIndex = replicateIndex;
  
  for (let i = 0; i < keys.length; i++) {
    const key = keys[(startIndex + i) % keys.length];
    try {
      const result = await action(key);
      replicateIndex = (startIndex + i + 1) % keys.length;
      return result;
    } catch (err: any) {
      lastError = err;
      console.warn(`Replicate chain: Key failed, trying next. Error: ${err.message}`);
      if (err.message && err.message.toLowerCase().includes('payload too large')) throw err;
    }
  }
  throw new Error(`All Replicate API keys in the rotation chain failed. Last error: ${lastError?.message}`);
}

let geminiIndex = 0;
async function executeWithGeminiChain<T>(action: (key: string) => Promise<T>): Promise<T> {
  const keys = parseKeys(process.env.GEMINI_API_KEY);
  if (keys.length === 0) throw new Error("GEMINI_API_KEY is missing. Required for timeline analysis. You can provide multiple comma-separated keys for rotation.");

  let lastError = null;
  let startIndex = geminiIndex;
  
  for (let i = 0; i < keys.length; i++) {
    const key = keys[(startIndex + i) % keys.length];
    try {
      const result = await action(key);
      geminiIndex = (startIndex + i + 1) % keys.length;
      return result;
    } catch (err: any) {
      lastError = err;
      console.warn(`Gemini chain: Key failed, trying next. Error: ${err.message}`);
    }
  }
  throw new Error(`All Gemini API keys in the rotation chain failed. Last error: ${lastError?.message}`);
}

// Utility to process the audio
async function processAudioJob(jobId: string, filePath: string) {
  try {
    // Phase 1: Replicate Demucs
    let stems = null;
    jobs.set(jobId, { id: jobId, status: 'processing_stems', message: 'Running Demucs deep learning model for audio stem separation...', stems: null, analysis: null });
    try {
      const fileBuffer = fs.readFileSync(filePath);
      const mimeType = filePath.endsWith('.mp3') ? 'mp3' : 'mp4';
      const base64Audio = `data:audio/${mimeType};base64,${fileBuffer.toString('base64')}`;

      stems = await executeWithReplicateChain(async (apiKey) => {
        const replicate = new Replicate({ auth: apiKey });
        return await replicate.run(
          "cjwbw/demucs:25a173108cff36ef9f80f854c162d01df9e6528be175794e80c142e03c21d7fa",
          { input: { audio: base64Audio } }
        );
      });
    } catch (err: any) {
      console.error("Replicate failed:", err);
      throw new Error("Failed to process stems: " + err.message);
    }

    // Phase 2: Gemini Audio Analysis
    let analysis = null;
    jobs.set(jobId, { id: jobId, status: 'analyzing_audio', message: 'Model finished separating stems. Running Gemini 1.5 Pro to analyze and timestamp all instruments and object sounds...', stems, analysis: null });
    try {
      analysis = await executeWithGeminiChain(async (apiKey) => {
        const ai = new GoogleGenAI({ apiKey });
        const mimeType = filePath.endsWith('.mp3') ? 'audio/mp3' : 'audio/mp4';
        const uploadResult = await ai.files.upload({ file: filePath, mimeType });
        
        const prompt = `Analyze this audio in detail. The user requested to split every instrument, voice, echo, chorus, and object sound perfectly into individual audio components. The first pipeline stage successfully separated the core acoustic stems (Vocals, Drums, Bass, Other).
      Your task as the 'Intelligence Layer' is to provide the critical 'Timeline & Object Identification' analysis to complete the request. 
      Listen closely to the audio. Identify every single distinct instrument (drums, guitars, bass, piano, synths, etc.) and every vocal effect (echo, chorus, harmonies). 
      Identify any and all specific object sounds, Foley, or environmental sound effects present in the mix. 
      Provide a highly detailed, chronological markdown timeline log with precise timestamps indicating exactly what sounds, instruments, and voices are occurring at each timestamp through the entirety of the track.`;

        const response = await ai.models.generateContent({
          model: 'gemini-1.5-pro',
          contents: [
              uploadResult,
              { text: prompt }
          ]
        });
        return response.text;
      });
    } catch (err: any) {
      console.error("Gemini failed:", err);
      analysis = "> Warning: Failed to generate audio timeline analysis using Gemini. " + err.message;
    }

    // Finished
    jobs.set(jobId, { id: jobId, status: 'completed', message: 'Audio processing completed successfully.', stems, analysis });

  } catch (err: any) {
    jobs.set(jobId, { ...(jobs.get(jobId) as Job), status: 'error', error: err.message, message: 'Job failed.' });
  } finally {
    // Clean up temporary file
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }
}

app.post('/api/jobs/youtube', async (req, res) => {
  const { url } = req.body;
  if (!url) {
    return res.status(400).json({ error: 'URL is required' });
  }

  const jobId = uuidv4();
  jobs.set(jobId, { id: jobId, status: 'downloading', message: 'Initializing YouTube stream download...', stems: null, analysis: null });
  res.json({ id: jobId });

  // Async process
  (async () => {
    const filePath = path.join(os.tmpdir(), `${jobId}.mp3`);
    try {
      await youtubedl(url, {
        format: 'bestaudio/best',
        output: filePath,
        noCheckCertificates: true,
        noWarnings: true,
        extractorArgs: 'youtube:player_client=android',
        addHeader: [
          'referer:youtube.com',
          'user-agent:Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        ]
      });

      await processAudioJob(jobId, filePath);

    } catch (err: any) {
      let errorMessage = err.message;
      if (errorMessage.includes("Sign in to confirm you're not a bot")) {
          errorMessage = "YouTube blocked the download (Bot Protection). Please use the 'File Upload' feature instead.";
      }
      jobs.set(jobId, { id: jobId, status: 'error', error: errorMessage, message: 'Failed to download YouTube audio.', stems: null, analysis: null });
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }
  })();
});

// Endpoint for direct file upload (fallback)
app.post('/api/jobs/upload', upload.single('audio'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded. Ensure field name is "audio" and it is not empty.' });
  }
  
  const jobId = uuidv4();
  const filePath = req.file.path;
  jobs.set(jobId, { id: jobId, status: 'pending', message: 'File received. Starting audio intelligence pipelines...', stems: null, analysis: null });
  res.json({ id: jobId });

  // Async process
  processAudioJob(jobId, filePath);
});

app.get('/api/jobs/:id', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) {
    return res.status(404).json({ error: 'Job not found' });
  }
  res.json(job);
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
