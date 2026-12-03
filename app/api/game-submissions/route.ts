import {NextResponse} from 'next/server'

export async function POST() {
  return NextResponse.json({error: {code: 'submission_endpoint_retired', message: 'Soumettez un build HTML5 ZIP avec chibasko.json depuis /publier-un-jeu.'}},
    {status: 410, headers: {'Cache-Control': 'no-store'}})
}
