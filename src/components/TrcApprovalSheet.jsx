// The EIA Approval Sheet of the internal EIA Technical Committee, laid out
// like the paper form. Rendered on screen and reused for printing
// (`printTrcApproval` in utils/trcSheet.js copies the markup into a print window with its own CSS).
import { forwardRef } from 'react'
import { approvalDate } from '../utils/trcSheet'

function Blank({ children }) {
  const text = children && String(children).trim()
  return <span className="trc-sheet__fill">{text || ' '}</span>
}

const TrcApprovalSheet = forwardRef(function TrcApprovalSheet({ approval: a }, ref) {
  const proponentLine = [a.proponent, a.facility_name].filter(Boolean)
    .filter((v, i, arr) => arr.indexOf(v) === i).join(' / ')
  return (
    <div className="trc-sheet" ref={ref}>
      <div className="trc-sheet__head">INTERNAL EIA TECHNICAL COMMITTEE</div>
      <div className="trc-sheet__head">EIA APPROVAL SHEET</div>

      <div className="trc-sheet__line"><b>NAME OF PROPONENT:</b> <Blank>{proponentLine}</Blank></div>
      <div className="trc-sheet__line"><b>ADDRESS:</b> <Blank>{a.address}</Blank></div>
      <div className="trc-sheet__line"><b>LOCATION:</b> <Blank>{a.location}</Blank></div>
      <div className="trc-sheet__line"><b>UNDERTAKING:</b> <Blank>{a.undertaking}</Blank></div>
      {a.facility_file_number && (
        <div className="trc-sheet__line"><b>FILE NUMBER:</b> <Blank>{a.facility_file_number}</Blank></div>
      )}

      <p className="trc-sheet__recommend">
        We hereby recommend that <Blank>{a.facility_name}</Blank> be issued with an Environmental Permit.
      </p>
      <div className="trc-sheet__line"><b>DATE:</b> <Blank>{approvalDate(a)}</Blank></div>

      <table className="trc-sheet__table">
        <thead>
          <tr><th style={{ width: '7%' }}>No.</th><th>NAME</th><th>RANK</th><th style={{ width: '26%' }}>SIGNATURE</th></tr>
        </thead>
        <tbody>
          {a.signatories.map((s, i) => {
            const sig = a.signatures?.[s.uid]
            return (
              <tr key={s.uid}>
                <td>{i + 1}.</td>
                <td>{(s.name ?? '').toUpperCase()}</td>
                <td>{s.rank}</td>
                <td className="trc-sheet__sig">
                  {sig?.signature_url && <img src={sig.signature_url} alt={`Signature of ${s.name}`} />}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
})

export default TrcApprovalSheet
