"""Read-only verification of main's effective checks and the candidate CI result."""
import argparse
import json
import re
import subprocess
import sys

def api(repo, path):
    result = subprocess.run(['gh','api','--paginate','--slurp',f'repos/{repo}/{path}'],capture_output=True,text=True,check=True)
    return json.loads(result.stdout)

def main():
    args = argparse.ArgumentParser()
    args.add_argument('--repo',required=True)
    args.add_argument('--sha',required=True)
    options=args.parse_args()
    if not re.fullmatch(r'[0-9a-f]{40}',options.sha): args.error('Full commit SHA required')
    repo=options.repo
    required={'application','migrations'}
    rules=[r for page in api(repo,'rules/branches/main') for r in page if r['type']=='required_status_checks']
    enforced={c['context'] for r in rules if r['parameters'].get('strict_required_status_checks_policy')
              for c in r['parameters']['required_status_checks'] if c.get('integration_id')==15368}
    branch=api(repo,'branches/main')[0]
    classic=branch.get('protection',{}).get('required_status_checks',{})
    if classic.get('enforcement_level') in ('everyone','non_admins'):
        protection=api(repo,'branches/main/protection')[0]
        required_classic=protection.get('required_status_checks',{})
        if protection.get('enforce_admins',{}).get('enabled') and required_classic.get('strict'):
            enforced.update(c['context'] for c in required_classic.get('checks',[]) if c.get('app_id')==15368)
    checks=[r for page in api(repo,'commits/'+options.sha+'/check-runs?filter=latest&per_page=100') for r in page['check_runs']]
    passed={r['name'] for r in checks if r['conclusion']=='success' and r['app']['id']==15368 and r['head_sha']==options.sha}
    print(json.dumps({'sha':options.sha,'missing_enforcement':sorted(required-enforced),'missing_success':sorted(required-passed)}))
    return 0 if required<=enforced and required<=passed else 1

if __name__=='__main__':
    sys.exit(main())
