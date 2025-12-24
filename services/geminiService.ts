import { GoogleGenAI, Type, Schema } from "@google/genai";
import { AnalysisResult } from "../types";

const SYSTEM_INSTRUCTION = `
You are an expert UI analyzer for mobile application screenshots. 
Your task is to identify the video title and the state of three specific interaction buttons: Like (Thumb), Coin (Circle with symbol), and Favorite (Star).

1. **Title Extraction**: Look for the main content title. It is usually bold text located above the interaction bar.
2. **Interaction Analysis**:
   - **Like Button**: Look for the Thumbs Up icon.
   - **Coin Button**: Look for the Coin icon (circle with a character inside).
   - **Favorite Button**: Look for the Star icon.
   
3. **State Determination**:
   - **Active (True)**: The icon or its surrounding text/box is colored PINK or RED.
   - **Inactive (False)**: The icon is GRAY, BLACK, or WHITE (monochrome).

Return the data in strictly valid JSON format.
`;

const RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    extractedTitle: {
      type: Type.STRING,
      description: "The main video title found in the image.",
    },
    isLikeActive: {
      type: Type.BOOLEAN,
      description: "True if the Like (thumb) button is Pink/Active, False if Gray.",
    },
    isCoinActive: {
      type: Type.BOOLEAN,
      description: "True if the Coin button is Pink/Active, False if Gray.",
    },
    isFavoriteActive: {
      type: Type.BOOLEAN,
      description: "True if the Favorite (star) button is Pink/Active, False if Gray.",
    },
  },
  required: ["extractedTitle", "isLikeActive", "isCoinActive", "isFavoriteActive"],
};

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export const analyzeImage = async (file: File): Promise<Omit<AnalysisResult, 'fileName' | 'isAllSelected'>> => {
  const apiKey = process.env.API_KEY;
  if (!apiKey) {
    throw new Error("API Key is missing.");
  }

  const ai = new GoogleGenAI({ apiKey });
  const { mimeType, data } = await processImageForAPI(file);

  // Retry logic for handling Rate Limits (429)
  const maxRetries = 5;
  let attempt = 0;

  while (attempt < maxRetries) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: mimeType,
                data: data,
              },
            },
            {
              text: "Analyze this image. Find the video title. Check if Like, Coin, and Favorite icons are active (Pink) or inactive (Gray).",
            },
          ],
        },
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: "application/json",
          responseSchema: RESPONSE_SCHEMA,
          temperature: 0.1,
        },
      });

      const textResponse = response.text;
      if (!textResponse) {
          throw new Error("No response from AI");
      }

      const json = JSON.parse(textResponse);
      return {
          extractedTitle: json.extractedTitle || "未识别到标题",
          isLikeActive: !!json.isLikeActive,
          isCoinActive: !!json.isCoinActive,
          isFavoriteActive: !!json.isFavoriteActive
      };

    } catch (error: any) {
      // Check for 429 Too Many Requests or 503 Service Unavailable
      const isRateLimit = error.message?.includes('429') || error.status === 429;
      const isServerOverload = error.message?.includes('503') || error.status === 503;

      if (isRateLimit || isServerOverload) {
        attempt++;
        const delay = Math.pow(2, attempt) * 1000 + Math.random() * 1000; // Exponential backoff + jitter
        console.warn(`API Busy (Attempt ${attempt}/${maxRetries}), retrying in ${Math.round(delay)}ms...`);
        await wait(delay);
      } else {
        console.error("Gemini Analysis Error:", error);
        throw error; // Throw other errors immediately
      }
    }
  }

  throw new Error("Failed to process image after multiple retries due to server load.");
};

/**
 * Prepares an image for the API by resizing it (if large) and converting to JPEG.
 * This ensures the payload is within limits and has a supported MIME type.
 */
const processImageForAPI = async (file: File): Promise<{ mimeType: string; data: string }> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        // Target dimensions: limit max dimension to 1536px (good balance for vision tasks)
        const MAX_SIZE = 1536;
        let width = img.width;
        let height = img.height;

        if (width > MAX_SIZE || height > MAX_SIZE) {
          if (width > height) {
            height = Math.round((height * MAX_SIZE) / width);
            width = MAX_SIZE;
          } else {
            width = Math.round((width * MAX_SIZE) / height);
            height = MAX_SIZE;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error("Failed to get canvas context"));
          return;
        }

        // Draw and resize
        ctx.drawImage(img, 0, 0, width, height);

        // Convert to standard JPEG
        const mimeType = 'image/jpeg';
        const dataUrl = canvas.toDataURL(mimeType, 0.85); // 85% quality
        
        // Extract base64 part
        const data = dataUrl.split(',')[1];
        
        resolve({ mimeType, data });
      };
      
      img.onerror = () => reject(new Error("Failed to load image"));
      img.src = event.target?.result as string;
    };
    
    reader.onerror = (e) => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
};