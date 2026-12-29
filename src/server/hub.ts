/* The Game API of the GameHub, see GAME_CONTRACT.md. The instance token never leaves this file. */

export interface Participant {
  playerId: string;
  displayName: string;
  host: boolean;
}

export type SessionResult =
  | { outcome: 'COMPLETED'; players: { playerId: string; placement: number; score?: number; finished?: boolean }[] }
  | { outcome: 'ABORTED'; reason: string };

const HEARTBEAT_MILLISECONDS = 15_000;
const TIMEOUT_MILLISECONDS = 8_000;
const DELIVERY_MILLISECONDS = 10 * 60_000;

export class HubConnection {
  private readonly apiUrl: string;
  private readonly instanceToken: string;
  private heartbeat: NodeJS.Timeout | undefined;

  constructor(apiUrl: string, instanceToken: string) {
    this.apiUrl = apiUrl.replace(/\/$/, '');
    this.instanceToken = instanceToken;
  }

  private call(method: string, path: string, body?: unknown): Promise<Response> {
    return fetch(this.apiUrl + path, {
      method,
      headers: {
        Authorization: `Bearer ${this.instanceToken}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT_MILLISECONDS),
    });
  }

  /** Repeats a call until the hub answers with something that a repetition would not change. */
  private async callPatiently(method: string, path: string, body: unknown, until: number): Promise<Response | null> {
    let delay = 1000;
    while (true) {
      try {
        const response = await this.call(method, path, body);
        if (response.status !== 429 && response.status < 500) return response;
      } catch {
        // No connection. The hub may just be restarting.
      }
      if (Date.now() + delay > until) return null;
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay = Math.min(delay * 2, 30_000);
    }
  }

  async loadParticipants(): Promise<Participant[]> {
    const response = await this.callPatiently('GET', '/session', undefined, Date.now() + 150_000);
    if (!response?.ok) throw new Error(`The hub does not name the participants (${response?.status ?? 'no answer'})`);
    const session = (await response.json()) as { players: Participant[] };
    return session.players;
  }

  /** The player behind a one-time code, `null` if the code is not valid. */
  async redeemTicket(ticket: string): Promise<Participant | null> {
    const response = await this.callPatiently('POST', '/tickets/redeem', { ticket }, Date.now() + 20_000);
    return response?.ok ? ((await response.json()) as Participant) : null;
  }

  startHeartbeat(onShutdown: () => void): void {
    const beat = async (): Promise<void> => {
      try {
        const response = await this.call('POST', '/heartbeat');
        if (!response.ok) return;
        const answer = (await response.json()) as { action?: string };
        if (answer.action === 'SHUTDOWN') onShutdown();
      } catch {
        // The next heartbeat comes in any case.
      }
    };
    void beat();
    this.heartbeat = setInterval(() => void beat(), HEARTBEAT_MILLISECONDS);
  }

  stopHeartbeat(): void {
    clearInterval(this.heartbeat);
  }

  async submitResult(result: SessionResult): Promise<boolean> {
    const response = await this.callPatiently('PUT', '/result', result, Date.now() + DELIVERY_MILLISECONDS);
    if (!response?.ok) console.error(`The hub did not accept the result (${response?.status ?? 'no answer'})`);
    return response?.ok ?? false;
  }
}
