curl -s -X DELETE "http://127.0.0.1:8080/emulator/v1/projects/demo-ivory/databases/(default)/documents" > /dev/null
curl -s -X DELETE "http://127.0.0.1:9099/emulator/v1/projects/demo-ivory/accounts" > /dev/null
echo "émulateurs vidés"
