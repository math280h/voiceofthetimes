import { type ChatInputCommandInteraction, SlashCommandBuilder } from 'discord.js';
import { Emoji } from '../emoji';

export const data = new SlashCommandBuilder()
  .setName('ping')
  .setDescription('Check if the bot is responding');

export async function execute(interaction: ChatInputCommandInteraction) {
  const sent = await interaction.reply({ content: 'Pinging...', fetchReply: true });
  const latency = sent.createdTimestamp - interaction.createdTimestamp;

  await interaction.editReply(
    `${Emoji.MusicalNote} Voice of The Times is alive!\n` +
      `${Emoji.Satellite} Latency: ${latency}ms\n` +
      `${Emoji.Heartbeat} WebSocket: ${interaction.client.ws.ping}ms`,
  );
}
