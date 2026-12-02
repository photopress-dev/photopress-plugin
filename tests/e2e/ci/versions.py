#!/usr/bin/env python3
"""
The WordPress versions the end-to-end tests run on in CI, as a GitHub Actions
matrix (.github/workflows/tests.yml), from WordPress.org's update offers:

  rc       The release candidate, while there is one (not a beta).
  current  The latest release.
  prior    The latest release of the branch before it.

Prints {"include": [{"role": ..., "version": ...}, ...]}. If WordPress.org
cannot be reached, only the latest release, as "latest", so the tests still run.
"""
import json
import re
import sys
import urllib.request

API = 'https://api.wordpress.org/core/version-check/1.7/?channel=beta'


def branch( version ):
	"""7.1 for 7.1.5 or 7.2-RC4."""
	return tuple( int( part ) for part in version.split( '-' )[ 0 ].split( '.' )[ :2 ] )


def versions( offers ):
	development = next( ( o[ 'version' ] for o in offers if o.get( 'response' ) == 'development' ), None )
	current = next( o[ 'version' ] for o in offers if o.get( 'response' ) == 'upgrade' )
	prior = next( ( o[ 'version' ] for o in offers if branch( o[ 'version' ] ) < branch( current ) ), None )

	matrix = []
	if development and re.search( r'-RC\d+$', development, re.I ) and branch( development ) > branch( current ):
		matrix.append( { 'role': 'rc', 'version': development } )
	matrix.append( { 'role': 'current', 'version': current } )
	if prior:
		matrix.append( { 'role': 'prior', 'version': prior } )
	return matrix


def main():
	try:
		with urllib.request.urlopen( API, timeout=30 ) as response:
			matrix = versions( json.load( response )[ 'offers' ] )
	except Exception as error:  # noqa: BLE001 -- any failure falls back to the latest release.
		print( f'WordPress.org versions not read ({ error }); testing the latest release only.', file=sys.stderr )
		matrix = [ { 'role': 'current', 'version': 'latest' } ]
	print( json.dumps( { 'include': matrix } ) )


if __name__ == '__main__':
	main()
