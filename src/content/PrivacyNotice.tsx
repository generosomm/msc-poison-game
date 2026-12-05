// Shown on the join screen. Pending SDAO review: see docs/privacy-notice-draft.md.
export function PrivacyNotice() {
  return (
    <details className="notice">
      <summary>Read the Data Privacy Notice</summary>
      <div className="notice-body">
        <p>
          Microsoft Student Community NU Laguna (MSC) runs this game for its Microsoft Teams event on
          December 5, 2026.
        </p>
        <p>
          <strong>What we collect:</strong> the full name you type, the answers you submit, when you joined
          and answered, and whether you were eliminated. In camera rounds, the one photo of your answer you
          take in the game page (photograph only the item; keep faces out of it). Your browser keeps a
          sign-in token so you stay in the game if you refresh. We do not ask for your email, student number
          or location, and we use no ads or tracking tools.
        </p>
        <p>
          <strong>Why:</strong> to run the game, to check that players are attendees of the Teams meeting,
          to announce winners, and to keep a record of MSC event results.
        </p>
        <p>
          <strong>Who sees it:</strong> MSC officers running the game. Photos are seen only by officers and
          are never shown on the shared screen. Winners&apos; names may be announced
          during the event. Our service providers Supabase (database) and Vercel (hosting) store and process
          the data for us.
        </p>
        <p>
          <strong>How long:</strong> we keep winners&apos; names and each game&apos;s final results as a record of MSC
          events; all other game data, including every photo, is deleted within 30 days.
        </p>
        <p>
          <strong>Your choices:</strong> joining is voluntary. To have your data removed, contact the MSC
          Gaming Committee officers through the event&apos;s Teams chat.
        </p>
      </div>
    </details>
  )
}
