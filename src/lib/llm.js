
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/
import {GoogleGenAI} from '@google/genai'
import {limitFunction} from 'p-limit'

const timeoutMs = 120_000
const maxRetries = 3
const ai = new GoogleGenAI({apiKey: process.env.API_KEY})

export default limitFunction(
  async ({model, prompt, inputFile, signal}) => {
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        const response = await ai.models.generateContent(
          {
            model,
            contents: [
              {
                role: 'user',
                parts: [
                  {text: prompt},
                  ...(inputFile
                    ? [
                        {
                          inlineData: {
                            data: inputFile.split(',')[1],
                            mimeType: 'image/jpeg'
                          }
                        }
                      ]
                    : [])
                ]
              }
            ]
          },
          {signal}
        )

        if (!response.candidates || response.candidates.length === 0) {
          throw new Error('No candidates')
        }

        const candidate = response.candidates[0];
        if (!candidate.content || !candidate.content.parts) {
          throw new Error('Response candidate missing content or parts');
        }

        const part = candidate.content.parts.find(p => p.inlineData)
        if (!part) {
          throw new Error('No image in response')
        }

        return 'data:image/png;base64,' + part.inlineData.data
      } catch (error) {
        if (signal?.aborted) return
        if (attempt === maxRetries - 1) throw error
        await new Promise(res => setTimeout(res, 1000 * Math.pow(2, attempt)))
      }
    }
  },
  {concurrency: 2}
)
