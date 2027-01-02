/** What an assistant's app is given to start Comet as its server. */
export const assistantConfig = (program: string) => JSON.stringify({ mcpServers: { comet: { command: program, args: ["--mcp"] } } }, null, 2);
export const claudeCodeCommand = (program: string) => `claude mcp add comet --scope user -- "${program}" --mcp`;
