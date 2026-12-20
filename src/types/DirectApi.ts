import { EncodedOutput, JobStatus, VideoProfile } from './index.js';

// Direct API Types for miniservice integration (3Speak Embeds)
export interface DirectJobRequest {
  // 🎯 VIDEO IDENTIFICATION (matches embed collection)
  owner: string;              // Video owner username
  permlink: string;           // Unique video identifier
  input_cid: string;          // IPFS hash of raw uploaded file
  
  // 🎬 ENCODING SETTINGS
  short: boolean;             // true = 480p only, trimmed to 2 minutes (3 minutes for 3Speak Pro); false = full encoding
  premium?: boolean;          // 3Speak Pro: all qualities (1080p/720p/480p) and 3-minute Shorts; false/omitted = 480p only, 2-minute Shorts

  // 🔐 GATED (paid) CONTENT
  gated?: boolean;            // true = encrypt every rendition with a key from 3speak-gate
  gate_video_id?: string;     // Stable video id the gate knows this asset by. Falls back to the (ephemeral, per-submission) job id when unset — only correct for a single, non-retried submission, so callers of gated jobs should always set this explicitly.
  preview_seconds?: number;   // Length of the unencrypted preview in seconds (default 10)

  // 🔔 CALLBACK NOTIFICATION
  webhook_url: string;        // URL to POST completion notification
  api_key: string;            // API key for webhook authentication
  
  // 📊 OPTIONAL METADATA (pass-through)
  frontend_app?: string;      // App that initiated request
  originalFilename?: string;  // Original uploaded filename
  duration?: number;          // Video duration in seconds (if known)
  
  // Legacy support (deprecated)
  input_uri?: string;         // DEPRECATED: Use input_cid instead
  video_id?: string;          // DEPRECATED: Use owner/permlink instead
}

export interface DirectJobResponse {
  job_id: string;
  status: JobStatus;
  message?: string;
  created_at: string;
  updated_at?: string;
  estimated_position?: number;
  progress?: number;
  result?: EncodedOutput[];
  error?: string;
}

export interface DirectJob {
  id: string;
  type: 'direct';
  status: JobStatus;
  created_at: string;
  updated_at?: string;
  started_at?: string;
  request: DirectJobRequest;
  progress?: number;
  result?: EncodedOutput[];
  error?: string;
}

export interface WebhookPayload {
  // 🎯 IDENTIFICATION (from original request)
  owner: string;
  permlink: string;
  input_cid: string;
  
  // ✅ ENCODING RESULT
  status: 'complete' | 'failed';
  progress?: number;           // 0-100 percentage (100 on complete, 0 on failed)
  manifest_cid?: string;      // IPFS hash of encoded HLS directory
  video_url?: string;          // Full IPFS URI to manifest.m3u8
  
  // 📊 PROCESSING INFO
  job_id: string;
  processing_time_seconds: number;
  qualities_encoded: string[];  // ["1080p", "720p", "480p"] or ["480p"]
  encoder_id: string;
  
  // 🚨 ERROR INFO (if failed)
  error?: string;
  
  // 📋 PASS-THROUGH METADATA
  frontend_app?: string;
  originalFilename?: string;
  
  // Timestamp
  timestamp: string;
}