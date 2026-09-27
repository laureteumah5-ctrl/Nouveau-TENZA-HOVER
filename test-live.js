import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
dotenv.config();

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
async function test() {
  try {
    const session = await ai.live.connect({
      model: "gemini-3.1-flash-live-preview"
    });
    console.log("Success with gemini-3.1-flash-live-preview");
    process.exit(0);
  } catch (err) {
    console.error("Failed 3.1:", err.message);
    try {
      const session2 = await ai.live.connect({
        model: "gemini-2.0-flash-exp"
      });
      console.log("Success with gemini-2.0-flash-exp");
      process.exit(0);
    } catch (e2) {
      console.error("Failed 2.0:", e2.message);
      process.exit(1);
    }
  }
}
test();
