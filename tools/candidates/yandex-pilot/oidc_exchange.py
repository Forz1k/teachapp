import urllib.parse


def exchange(env, account, request):
    base = env["ACTIONS_ID_TOKEN_REQUEST_URL"]
    if urllib.parse.urlsplit(base).scheme != "https":
        raise ValueError("invalid OIDC endpoint")
    query = urllib.parse.urlencode({"audience": "https://github.com/Forz1k"})
    auth = {"Authorization": "Bearer " + env["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]}
    token = request(base + ("&" if "?" in base else "?") + query, auth)["value"]
    form = {"grant_type": "urn:ietf:params:oauth:grant-type:token-exchange",
            "requested_token_type": "urn:ietf:params:oauth:token-type:access_token",
            "subject_token_type": "urn:ietf:params:oauth:token-type:id_token",
            "subject_token": token, "audience": account}
    iam = request("https://auth.yandex.cloud/oauth/token",
                  {"Content-Type": "application/x-www-form-urlencoded"}, form)["access_token"]
    return iam
