export function createAdminNotificationHub() {
  const subscribers = new Set();

  return {
    subscribe(response) {
      subscribers.add(response);
      return () => subscribers.delete(response);
    },
    publishRegistration(applicationId) {
      const event = `event: new-registration\ndata: ${JSON.stringify({ applicationId })}\n\n`;
      for (const response of subscribers) {
        if (response.destroyed || response.writableEnded || response.writable === false) {
          subscribers.delete(response);
          continue;
        }
        response.write(event);
      }
    }
  };
}
