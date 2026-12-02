import { GoogleGenAI, Type } from '@google/genai';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add your key in Settings > Secrets to use live AI planning.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function runBookingAssistant(params: {
  prompt: string;
  resourcesSummary: string;
  bookingsSummary: string;
}): Promise<{
  reply: string;
  suggestedResourceName?: string;
  suggestedDate?: string;
  suggestedStartTime?: string;
  suggestedEndTime?: string;
  suggestedPriorityLevel?: number;
}> {
  const ai = getAiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `User Request: ${params.prompt}\n\nAvailable Campus Resources:\n${params.resourcesSummary}\n\nCurrent Scheduled Bookings:\n${params.bookingsSummary}`,
    config: {
      systemInstruction:
        'You are the CAMPUSORA Smart Campus Booking Assistant. Analyze the available resources and existing bookings, recommend the best conflict-free resource, date (YYYY-MM-DD), startTime (HH:MM 24h), endTime (HH:MM 24h), and priorityLevel (1-5), and explain concisely in plain language.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reply: { type: Type.STRING },
          suggestedResourceName: { type: Type.STRING },
          suggestedDate: { type: Type.STRING },
          suggestedStartTime: { type: Type.STRING },
          suggestedEndTime: { type: Type.STRING },
          suggestedPriorityLevel: { type: Type.INTEGER },
        },
        required: ['reply'],
      },
    },
  });

  const text = (response.text ?? '{}').trim();
  return JSON.parse(text);
}

export async function runEventPlanner(params: {
  eventTitle: string;
  eventDescription: string;
  attendees: number;
  targetDate: string;
  resourcesSummary: string;
}): Promise<{
  summary: string;
  sessions: Array<{
    sessionTitle: string;
    recommendedResourceName: string;
    date: string;
    startTime: string;
    endTime: string;
    participants: number;
    priorityLevel: number;
    equipmentNeeded: string;
  }>;
}> {
  const ai = getAiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Event: ${params.eventTitle}\nDetails: ${params.eventDescription}\nExpected Attendees: ${params.attendees}\nTarget Start Date: ${params.targetDate}\n\nCampus Resources:\n${params.resourcesSummary}`,
    config: {
      systemInstruction:
        'You are the CAMPUSORA AI Event Planner. Break the campus event into 2 to 4 realistic sessions mapped strictly to the provided campus resource names, respecting room capacities, with 24h HH:MM times and YYYY-MM-DD dates.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          sessions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sessionTitle: { type: Type.STRING },
                recommendedResourceName: { type: Type.STRING },
                date: { type: Type.STRING },
                startTime: { type: Type.STRING },
                endTime: { type: Type.STRING },
                participants: { type: Type.INTEGER },
                priorityLevel: { type: Type.INTEGER },
                equipmentNeeded: { type: Type.STRING },
              },
              required: [
                'sessionTitle',
                'recommendedResourceName',
                'date',
                'startTime',
                'endTime',
                'participants',
                'priorityLevel',
              ],
            },
          },
        },
        required: ['summary', 'sessions'],
      },
    },
  });

  const text = (response.text ?? '{"summary":"","sessions":[]}').trim();
  return JSON.parse(text);
}
